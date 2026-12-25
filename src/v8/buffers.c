/* Memory for the buffers of a page. V8 would take as much as a script asks for. */
#include "page.h"
#include <stdatomic.h>
#include <stdlib.h>

/* All buffers of a page together, in bytes. */
#define MOST ((size_t)2000000000)

typedef struct { atomic_size_t used; } Store;

static bool take(Store *s, size_t n) {
  if (n <= MOST && atomic_fetch_add(&s->used, n) + n <= MOST) return true;
  if (n <= MOST) atomic_fetch_sub(&s->used, n);
  return false;
}
static void *give(void *store, size_t n) {
  if (!take(store, n)) return 0;
  void *p = calloc(1, n ? n : 1);
  if (!p) atomic_fetch_sub(&((Store *)store)->used, n);
  return p;
}
/* Also called by the threads that V8 cleans up with. */
static void take_back(void *store, void *p, size_t n) { free(p); atomic_fetch_sub(&((Store *)store)->used, n); }
static size_t most(void *store) { return MOST; }

/* The last function is for the end, when no buffer can be left. */
static const Allocator functions = { give, give, take_back, free, most };

X *new_buffers(void) { return v8__ArrayBuffer__Allocator__NewRustAllocator(calloc(1, sizeof(Store)), &functions); }
