/* Large buffers, in a file while nobody looks at them.
 *
 * A program that packs pictures in a worker takes hundreds of megabytes and never gives them back:
 * the memory of WebAssembly can only grow. The page keeps the worker for the next picture, which
 * may come in an hour. Until then the bytes lie there for nothing.
 *
 * So when nothing has run for a while, they are written into a file without a name, and the file is
 * mapped to the very place where they were. For scripts and machine code nothing has changed. Whoever
 * reads a page of it gets it from the file, and whoever writes gets a copy of that page in memory.
 * The next time only these copies are written, and the system says which pages they are. A worker
 * that is woken for a trifle therefore costs the disk next to nothing. */
#define _GNU_SOURCE
#include "attic.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#ifndef __APPLE__
#include <sys/vfs.h>
#endif

#define SOME 512 /* pages that are asked about at once */

/* Which of up to SOME pages are in memory of our own, and not in a file or never touched, which means
 * zero. What the system has packed or put into its swap is our own as well. */
static bool look(char *at, size_t n, size_t page, bool *is_own) {
#ifdef __APPLE__
  char said[SOME];
  if (mincore(at, n * page, said)) return false;
  for (size_t i = 0; i < n; i++) is_own[i] = (said[i] & MINCORE_ANONYMOUS) && (said[i] & (MINCORE_INCORE | MINCORE_PAGED_OUT));
#else
  static int map; uint64_t said[SOME];
  if (!map) map = open("/proc/self/pagemap", O_RDONLY | O_CLOEXEC);
  if (map < 0 || pread(map, said, n * 8, (off_t)((uintptr_t)at / page * 8)) != (ssize_t)(n * 8)) return false;
  for (size_t i = 0; i < n; i++) is_own[i] = (said[i] >> 62 & 1) || ((said[i] >> 63 & 1) && !(said[i] >> 61 & 1));
#endif
  return true;
}

int attic_file(const char *folder) {
  char name[1024];
  if (snprintf(name, sizeof name, "%s/cyclops-XXXXXX", *folder ? folder : "/tmp") >= (int)sizeof name) return -1;
  int file = mkstemp(name); /* for this user only */
  if (file < 0) return -1;
  unlink(name); fcntl(file, F_SETFD, FD_CLOEXEC);
#ifndef __APPLE__
  struct statfs s; /* a folder that lies in memory itself is of no use */
  if (fstatfs(file, &s) || s.f_type == 0x01021994 || s.f_type == 0x858458f6) { close(file); return -1; }
#endif
  return file;
}

bool attic_write(int file, const char *at, size_t n, size_t to) {
  while (n) {
    ssize_t done = pwrite(file, at, n, (off_t)to);
    if (done < 0 && errno == EINTR) continue;
    if (done <= 0) return false;
    at += done; to += (size_t)done; n -= (size_t)done;
  }
  return true;
}

/* What was written is still in memory, and macOS takes its time with a file that has no name: tens of
 * megabytes were there after five minutes. Only what is on the disk can be dropped. */
void attic_flush(int file) {
#ifdef __APPLE__
  fsync(file);
#endif
}

/* Writes the pages that are our own, or `all`. */
static int64_t write_own(int file, char *at, size_t size, bool all) {
  size_t page = (size_t)sysconf(_SC_PAGESIZE); int64_t written = 0;
  for (size_t from = 0; from < size; from += SOME * page) {
    size_t n = (size - from) / page; bool is_own[SOME];
    if (n > SOME) n = SOME;
    if (all) memset(is_own, true, sizeof is_own); else if (!look(at + from, n, page, is_own)) return -1;
    for (size_t i = 0, k; i < n; i = k + 1) {
      for (k = i; k < n && is_own[k]; k++);
      if (k > i && !attic_write(file, at + from + i * page, (k - i) * page, from + i * page)) return -1;
      written += (int64_t)((k - i) * page);
    }
  }
  return written;
}
size_t attic_owed(const Stored *s, char *at) {
  size_t page = (size_t)sysconf(_SC_PAGESIZE), owed = 0;
  if (!s->is_mapped) return 0;
  for (size_t from = 0; from < s->size; from += SOME * page) {
    size_t n = (s->size - from) / page; bool is_own[SOME];
    if (n > SOME) n = SOME;
    if (!look(at + from, n, page, is_own)) return owed;
    for (size_t i = 0; i < n; i++) owed += is_own[i] ? page : 0;
  }
  return owed;
}
int64_t attic_store(Stored *s, char *at, size_t size, const char *folder) {
  size_t page = (size_t)sysconf(_SC_PAGESIZE);
  if ((uintptr_t)at % page || size % page) return -1;
  /* Memory that has grown may have moved in between, so what the system says of its pages may be about
   * others than those in our file. Then everything goes into a new one. */
  bool has_grown = s->is_mapped && s->size != size;
  if (!s->is_mapped || has_grown) {
    attic_forget(s);
    if ((s->file = attic_file(folder)) < 0 || ftruncate(s->file, (off_t)size)) { attic_forget(s); return -1; }
    s->size = size;
  }
  int64_t written = write_own(s->file, at, size, has_grown);
  /* If the disk is full, the pages stay where they are, and nothing is lost. */
  if (written <= 0) { if (!s->is_mapped) attic_forget(s); return written; }
  /* Nobody could go on if the old pages were gone and the new ones not there. */
  if (mmap(at, size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_FIXED, s->file, 0) != at) abort();
  s->is_mapped = true;
  attic_flush(s->file);
  return written;
}
void attic_forget(Stored *s) { if (s->file > 0) close(s->file); s->file = 0; s->size = 0; s->is_mapped = false; }

char *attic_text(const char *text, size_t size, const char *folder) {
  int file = attic_file(folder);
  if (file < 0) return 0;
  void *at = attic_write(file, text, size, 0) ? mmap(0, size, PROT_READ, MAP_SHARED, file, 0) : MAP_FAILED;
  if (at != MAP_FAILED) attic_flush(file);
  close(file);
  return at == MAP_FAILED ? 0 : at;
}
