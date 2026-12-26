/* A page as it is once the prelude has run, kept for the pages after it.
 *
 * To read and run the prelude takes V8 twenty milliseconds, and the result is the same each time. So
 * one page is made only to be written down, and later ones begin as copies of it. V8 calls that a
 * snapshot. It knows about its own objects, but not which of them Blood holds and by what number:
 * that is written down here as well, together with some notes of Blood's own. */
#include "page.h"
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { const char *data; int size; } Blob;
void v8__SnapshotCreator__CONSTRUCT(X *, const uint64_t *params);
void v8__SnapshotCreator__DESTRUCT(X *);
X *v8__SnapshotCreator__GetIsolate(X *);
void v8__SnapshotCreator__SetDefaultContext(X *, const X *);
size_t v8__SnapshotCreator__AddContext(X *, const X *);
size_t v8__SnapshotCreator__AddData_to_context(X *, const X *, const X *);
Blob v8__SnapshotCreator__CreateBlob(X *, int);
const X *v8__Context__GetDataFromSnapshotOnce(const X *, size_t);

/* The numbers are those under which V8 gives back a piece of data, or -1 for nothing. */
typedef struct { Blob blob; int64_t *kept; uint32_t kept_len; int64_t node, import_, meta; char *notes; size_t notes_len; } Image;
static _Atomic(Image *) image;

/* The program can bring its image along: `tools/dev.sh release` builds it, lets it write the file
 * `image.bin`, and builds it again. Without that the image is made when the second page is opened.
 * In the file are these numbers, then the blob, the numbers of what is kept, and the notes. */
typedef struct { uint64_t mark, blob, kept, notes; int64_t node, import_, meta, none; } Head;
#define MARK 0x31656761706379ull
#if __has_include("image.bin")
#ifdef __APPLE__
__asm__(".section __TEXT,__const\n.p2align 4\n_cyv8_own_image:\n.incbin \"image.bin\"\n.text\n");
#else
__asm__(".section .rodata\n.p2align 4\ncyv8_own_image:\n.incbin \"image.bin\"\n.text\n");
#endif
extern const char cyv8_own_image[];
static uint64_t own_sum;
uint64_t program_sum(void) { return own_sum; }
void find_image(void) {
  const Head *h = (const Head *)cyv8_own_image;
  if (h->mark != MARK) return;
  static Image own;
  const char *at = cyv8_own_image + sizeof *h, *kept = at + ((h->blob + 7) & ~7ull);
  own = (Image){ { at, (int)h->blob }, (int64_t *)kept, (uint32_t)h->kept, h->node, h->import_, h->meta, (char *)kept + h->kept * 8, h->notes };
  own_sum = sum_of(own.blob.data, h->blob, 0);
  atomic_store(&image, &own);
}
#else
uint64_t program_sum(void) { return 0; }
void find_image(void) {}
#endif
/* Writes the image into a file. Some bytes after the blob make the numbers lie even. */
bool cyv8_write_image(const char *path) {
  Image *i = atomic_load(&image);
  FILE *f = i ? fopen(path, "wb") : 0;
  if (!f) return false;
  size_t more = (size_t)-i->blob.size & 7;
  Head h = { MARK, (uint64_t)i->blob.size, i->kept_len, i->notes_len, i->node, i->import_, i->meta, 0 };
  bool ok = fwrite(&h, sizeof h, 1, f) && fwrite(i->blob.data, (size_t)i->blob.size, 1, f) && (!more || fwrite("\0\0\0\0\0\0\0", more, 1, f)) && fwrite(i->kept, 8, i->kept_len, f) == i->kept_len && fwrite(i->notes, i->notes_len, 1, f);
  return fclose(f) == 0 && ok;
}

/* Texts of scripts that every page has, and that lie in the program anyway. V8 asks for the bytes
 * through a table of functions, as an object of C++ has it, so the pages need no copies: the prelude
 * alone would be 600 KB for each. They are ASCII and stay for good. */
typedef struct { const void *functions; const char *data; size_t len; } Shared;
static void nothing(const Shared *s) {}
static bool yes(const Shared *s) { return true; }
static size_t unknown(const Shared *s) { return SIZE_MAX; }
static const char *data_of(const Shared *s) { return s->data; }
static size_t len_of(const Shared *s) { return s->len; }
static const void *const table[] = { 0, 0, nothing, nothing, yes, nothing, unknown, nothing, nothing, nothing, nothing, data_of, len_of };
static Shared shared[32];
static size_t shared_len;
void cyv8_share(const char *text, size_t len) {
  if (shared_len == sizeof shared / sizeof *shared) return;
  for (size_t i = 0; i < len; i++) if (text[i] & 0x80) return;
  shared[shared_len++] = (Shared){ table + 2, text, len };
}
const X *shared_text(Page *p, const char *text, size_t len) {
  for (size_t i = 0; i < shared_len; i++) if (shared[i].len == len && (shared[i].data == text || !memcmp(shared[i].data, text, len))) return v8__String__NewExternalOneByteConst(p->isolate, &shared[i]);
  return 0;
}

/* What objects of the prelude know of ours. In a copy it is whatever has the same number. */
#define S(i) (intptr_t)&shared[i], (intptr_t)&shared[i + 1], (intptr_t)&shared[i + 2], (intptr_t)&shared[i + 3]
static const intptr_t outside[] = { (intptr_t)on_native, (intptr_t)on_own, (intptr_t)on_caller, S(0), S(4), S(8), S(12), S(16), S(20), S(24), S(28), 0 };
#undef S

enum { SNAPSHOT = 8, OUTSIDE = 15 }; /* their places in the parameters */

X *open_model(Page *p, uint64_t *params) {
  params[OUTSIDE] = (uint64_t)outside;
  p->model = calloc(1, 64);
  v8__SnapshotCreator__CONSTRUCT(p->model, params);
  return v8__SnapshotCreator__GetIsolate(p->model);
}
/* Whether the new page is going to be a copy. */
bool use_image(uint64_t *params) {
  Image *i = atomic_load(&image);
  if (!i) return false;
  params[SNAPSHOT] = (uint64_t)&i->blob; params[OUTSIDE] = (uint64_t)outside;
  return true;
}
/* A copy finds an empty context beside its own in the image: V8 would answer `New` with another copy. */
const X *new_context(Page *p, const X *global) { return p->is_copy ? v8__Context__FromSnapshot(p->isolate, 0, global, 0) : v8__Context__New(p->isolate, 0, global, 0); }
static int64_t write_one(Page *p, const X *v) { return v ? (int64_t)v8__SnapshotCreator__AddData_to_context(p->model, p->context, v) : -1; }
static const X *read_one(Page *p, int64_t at) {
  const X *v = at < 0 ? 0 : v8__Context__GetDataFromSnapshotOnce(p->context, (size_t)at);
  return v ? v8__Global__New(p->isolate, v) : 0;
}
/* The rest of a copy: what Blood holds gets the numbers that it had. */
void read_image(Page *p) {
  Image *i = atomic_load(&image);
  for (uint32_t k = 0; k < i->kept_len; k++) {
    const X *v = read_one(p, i->kept[k]);
    list_add(&p->globals, v);
  }
  p->import_ = read_one(p, i->import_); p->meta = read_one(p, i->meta);
  const X *node = read_one(p, i->node);
  list_add(&p->things[0], node);
  if (node) mark_thing(node, 2);
}
/* What Blood wrote about the page that this one is a copy of. Nothing if it is none. */
size_t cyv8_image_notes(uint64_t page, char *out, size_t room) {
  Image *i = atomic_load(&image);
  if (!((Page *)page)->is_copy) return 0;
  if (i->notes_len <= room) memcpy(out, i->notes, i->notes_len);
  return i->notes_len;
}
/* A program that opens one page does better without. True once, for the second page. */
bool cyv8_is_time_for_image(void) { static atomic_int pages; return atomic_fetch_add(&pages, 1) == 1 && !atomic_load(&image); }
/* Writes down a page that was opened for this, and ends it. The document is the only node that a
 * script has seen by now. */
void cyv8_freeze(uint64_t page, const char *notes, size_t len) {
  Page *p = page_in(page);
  X *model = p->model;
  Image *i = calloc(1, sizeof *i);
  i->notes = malloc(len + 1); memcpy(i->notes, notes, len); i->notes_len = len;
  i->kept_len = p->globals.len; i->kept = calloc(i->kept_len + 1, sizeof *i->kept);
  for (uint32_t k = 0; k < i->kept_len; k++) i->kept[k] = write_one(p, p->globals.at[k]);
  i->import_ = write_one(p, p->import_); i->meta = write_one(p, p->meta);
  const X *node = p->things[0].len ? p->things[0].at[0] : 0;
  if (node) mark_thing(node, 0);
  i->node = write_one(p, node);
  v8__SnapshotCreator__SetDefaultContext(model, p->context);
  v8__SnapshotCreator__AddContext(model, v8__Context__New(p->isolate, 0, 0, 0));
  close_contents(p);
  i->blob = v8__SnapshotCreator__CreateBlob(model, 1); /* with the code of functions that have run */
  v8__SnapshotCreator__DESTRUCT(model);
  free(model);
  close_rest(p);
  if (i->blob.data) atomic_store(&image, i);
}
