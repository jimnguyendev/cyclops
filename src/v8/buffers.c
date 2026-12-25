/* Memory for the buffers of a page. V8 would take as much as a script asks for. */
#include "page.h"
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

/* All buffers of a page together, in bytes. */
#define MOST ((size_t)2000000000)
/* From this size on a buffer has pages of its own, and can go into a file. */
#define LARGE ((size_t)4000000)

typedef struct Large { struct Large *next; char *at; size_t size; Stored stored; } Large;
/* The threads that V8 cleans up with give back too. */
struct Store { pthread_mutex_t lock; size_t used; Large *large; };

static size_t whole(size_t n) { size_t page = (size_t)sysconf(_SC_PAGESIZE); return (n + page - 1) / page * page; }
static void *give_large(Store *s, size_t n) {
  Large *l = calloc(1, sizeof *l);
  if (!l) return 0;
  l->size = whole(n); l->at = mmap(0, l->size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
  if (l->at == MAP_FAILED) { free(l); return 0; }
  l->next = s->large; s->large = l;
  return l->at;
}
static void *give(void *store, size_t n) {
  Store *s = store; void *p = 0;
  pthread_mutex_lock(&s->lock);
  if (n <= MOST && s->used + n <= MOST && (p = n >= LARGE ? give_large(s, n) : calloc(1, n ? n : 1))) s->used += n;
  pthread_mutex_unlock(&s->lock);
  return p;
}
static void take_back(void *store, void *p, size_t n) {
  Store *s = store; Large *l = 0;
  pthread_mutex_lock(&s->lock);
  s->used -= n;
  if (n >= LARGE) for (Large **at = &s->large; *at; at = &(*at)->next) if ((*at)->at == p) { l = *at; *at = l->next; break; }
  pthread_mutex_unlock(&s->lock);
  if (!l) { free(p); return; }
  munmap(l->at, l->size); attic_forget(&l->stored); free(l);
}
static size_t most(void *store) { return MOST; }

/* The last function is for the end, when no buffer can be left. */
static void end(void *store) { pthread_mutex_destroy(&((Store *)store)->lock); free(store); }
static const Allocator functions = { give, give, take_back, end, most };

X *new_buffers(Store **store) {
  Store *s = *store = calloc(1, sizeof(Store));
  pthread_mutex_init(&s->lock, 0);
  return v8__ArrayBuffer__Allocator__NewRustAllocator(s, &functions);
}

/* Memories of WebAssembly are V8's own. The page keeps a number for each. As long as a memory lives it
 * stays where it is, or moves when it grows, and then it is a new one for us. Whoever is not in the list
 * is forgotten, so the list must be whole: much of a memory that still lives may be only in its file. */
static int64_t store_memories(Page *p, const X *list, const char *folder) {
  int64_t written = 0;
  for (Memory *m = p->memories; m; m = m->next) m->is_there = false;
  uint32_t n = v8__Array__Length(list);
  for (uint32_t i = 0; i + 1 < n; i += 2) {
    const X *number = v8__Object__GetIndex(list, p->context, i), *buffer = v8__Object__GetIndex(list, p->context, i + 1);
    if (!number || !buffer || !v8__Value__IsArrayBuffer(buffer)) return written;
    double id = v8__Number__Value(number); char *at = v8__ArrayBuffer__Data(buffer); size_t size = v8__ArrayBuffer__ByteLength(buffer);
    if (size < LARGE) continue;
    Memory *m = p->memories;
    while (m && m->id != id) m = m->next;
    if (!m) { if (!(m = calloc(1, sizeof *m))) return written; m->id = id; m->next = p->memories; p->memories = m; }
    if (m->at != at) { attic_forget(&m->stored); m->at = at; }
    m->is_there = true;
    int64_t more = attic_store(&m->stored, at, size, folder);
    if (more > 0) written += more;
  }
  for (Memory **at = &p->memories; *at;) {
    Memory *m = *at;
    if (m->is_there) { at = &m->next; continue; }
    *at = m->next; attic_forget(&m->stored); free(m);
  }
  return written;
}
void forget_memories(Page *p) {
  for (Memory *m = p->memories, *next; m; m = next) { next = m->next; attic_forget(&m->stored); free(m); }
  p->memories = 0;
}

/* Puts the large buffers of a page in which nothing runs into files in `folder`. `memories` is a list of
 * a number and a buffer for each memory of WebAssembly. Answers how many bytes were written. */
uint64_t cyv8_store(uint64_t page, const Value *memories, const char *name, size_t len) {
  Page *p = page_in(page); Store *s = p->store; int64_t written = 0;
  char folder[1024]; uint64_t scope[8];
  if (len >= sizeof folder) return 0;
  memcpy(folder, name, len); folder[len] = 0;
  v8__HandleScope__CONSTRUCT(scope, p->isolate);
  const X *list = local_of(p, memories);
  if (list && v8__Value__IsArray(list)) written = store_memories(p, list, folder);
  v8__HandleScope__DESTRUCT(scope);
  pthread_mutex_lock(&s->lock);
  for (Large *l = s->large; l; l = l->next) { int64_t more = attic_store(&l->stored, l->at, l->size, folder); if (more > 0) written += more; }
  pthread_mutex_unlock(&s->lock);
  return (uint64_t)written;
}
/* How many bytes have a place in a file. Some of them may have been read or changed since. */
uint64_t cyv8_stored(uint64_t page) {
  Page *p = (Page *)page; uint64_t n = 0;
  for (Memory *m = p->memories; m; m = m->next) if (m->stored.is_mapped) n += m->stored.size;
  pthread_mutex_lock(&p->store->lock);
  for (Large *l = p->store->large; l; l = l->next) if (l->stored.is_mapped) n += l->stored.size;
  pthread_mutex_unlock(&p->store->lock);
  return n;
}
uint64_t cyv8_runs(uint64_t page) { return ((Page *)page)->runs; }
