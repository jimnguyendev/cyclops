/* Values on their way between V8 and Blood. Nothing here runs a script. */
#include "page.h"
#include <stdlib.h>
#include <string.h>

uint32_t list_add(List *l, const X *v) {
  if (l->len == l->room) { l->room = l->room ? l->room * 2 : 64; l->at = realloc(l->at, l->room * sizeof *l->at); }
  l->at[l->len] = v;
  return l->len++;
}
const X *text_of(Page *p, const char *text, size_t len) { return v8__String__NewFromUtf8(p->isolate, text, 0, (int)len); }
static Value local(Page *p, uint32_t tag, const X *v) { return (Value){ .tag = tag, .id = list_add(&p->locals, v) }; }

/* A node or a surface is an object with two fields: what it is, and its number. */
static bool thing_of(const X *v, Value *out) {
  if (v8__Object__InternalFieldCount(v) != 2) return false;
  uintptr_t word = (uintptr_t)v8__Object__GetAlignedPointerFromInternalField(v, 0, 0);
  if (!(word & 6)) return false;
  *out = (Value){ .tag = word & 2 ? NODE : SURFACE, .id = (uint32_t)(word >> 3) };
  return true;
}

Value value_of(Page *p, const X *v) {
  if (!v || v8__Value__IsUndefined(v)) return (Value){ .tag = UNDEFINED };
  if (v8__Value__IsNumber(v)) return (Value){ .tag = NUMBER, .number = v8__Number__Value(v) };
  if (v8__Value__IsString(v)) return local(p, STRING, v);
  if (v8__Value__IsObject(v)) { Value thing; return thing_of(v, &thing) ? thing : local(p, OBJECT, v); }
  if (v8__Value__IsNull(v)) return (Value){ .tag = NULL_ };
  if (v8__Value__IsBoolean(v)) return (Value){ .tag = BOOL, .is = v8__Value__IsTrue(v) };
  return local(p, v8__Value__IsBigInt(v) ? BIG : SYMBOL, v);
}
const X *local_of(Page *p, const Value *v) {
  switch (v->tag) {
    case NULL_: return v8__Null(p->isolate);
    case BOOL: return v8__Boolean__New(p->isolate, v->is);
    case NUMBER: return v8__Number__New(p->isolate, v->number);
    case STRING: case SYMBOL: case OBJECT: case BIG: {
      List *l = v->id & KEPT ? &p->globals : &p->locals;
      uint32_t i = v->id & ~KEPT;
      if (i < l->len && l->at[i]) return l->at[i];
      break;
    }
    case NODE: case SURFACE: {
      List *l = &p->things[v->tag - NODE];
      if (v->id < l->len && l->at[v->id]) return l->at[v->id];
    }
  }
  return v8__Undefined(p->isolate);
}

/* Keeps a value until it is dropped. Whoever keeps one drops that one, even if it was kept before. */
Value cyv8_keep(uint64_t page, const Value *v) {
  Page *p = page_in(page);
  if (v->tag < STRING) return *v;
  const X *g = v8__Global__New(p->isolate, local_of(p, v));
  uint32_t i = p->spare_len ? p->spare[--p->spare_len] : list_add(&p->globals, 0);
  p->globals.at[i] = g;
  return (Value){ .tag = v->tag > BIG ? OBJECT : v->tag, .id = i | KEPT };
}
void cyv8_drop(uint64_t page, const Value *v) {
  Page *p = page_in(page);
  if (v->tag < STRING || v->tag > BIG || !(v->id & KEPT)) return;
  uint32_t i = v->id & ~KEPT;
  if (i >= p->globals.len || !p->globals.at[i]) return;
  v8__Global__Reset(p->globals.at[i]); p->globals.at[i] = 0;
  if (p->spare_len == p->spare_room) { p->spare_room = p->spare_room ? p->spare_room * 2 : 64; p->spare = realloc(p->spare, p->spare_room * sizeof *p->spare); }
  p->spare[p->spare_len++] = i;
}
/* Between two tasks: forgets all values but those that are kept, and `n` that the next task needs. */
void cyv8_fresh(uint64_t page, Value *needed, size_t n) {
  Page *p = page_in(page);
  if (p->depth > 0 || (needed && p->locals.len < 256)) return;
  const X **held = malloc((n + 1) * sizeof *held);
  for (size_t i = 0; i < n; i++) held[i] = needed[i].tag >= STRING && needed[i].tag <= BIG && !(needed[i].id & KEPT) ? v8__Global__New(p->isolate, local_of(p, &needed[i])) : 0;
  v8__HandleScope__DESTRUCT(p->scope); v8__HandleScope__CONSTRUCT(p->scope, p->isolate);
  p->locals.len = 0;
  for (size_t i = 0; i < n; i++) if (held[i]) { needed[i].id = list_add(&p->locals, v8__Local__New(p->isolate, held[i])); v8__Global__Reset(held[i]); }
  free(held);
}

/* Texts */
uint32_t cyv8_text(uint64_t page, const char *text, size_t len) { Page *p = page_in(page); return list_add(&p->locals, text_of(p, text, len)); }
uint32_t cyv8_latin(uint64_t page, const uint8_t *text, size_t len) { Page *p = page_in(page); return list_add(&p->locals, v8__String__NewFromOneByte(p->isolate, text, 0, (int)len)); }
/* Writes a string as UTF-8 if there is room for it, and answers how much it needs. */
size_t cyv8_utf8(uint64_t page, const Value *v, char *out, size_t room) {
  Page *p = page_in(page);
  if (v->tag != STRING) return 0;
  const X *s = local_of(p, v);
  size_t units = (size_t)v8__String__Length(s);
  if (units * 3 > room) { size_t need = (size_t)v8__String__Utf8Length(s, p->isolate); if (need > room) return need; }
  return v8__String__WriteUtf8_v2(s, p->isolate, out, room, 2, 0);
}
/* The same with a byte for each character, or -1 if some do not fit into one. */
int64_t cyv8_latin_of(uint64_t page, const Value *v, uint8_t *out, size_t room) {
  Page *p = page_in(page);
  if (v->tag != STRING) return -1;
  const X *s = local_of(p, v);
  int64_t len = v8__String__Length(s);
  if ((size_t)len > room) return len;
  if (!v8__String__ContainsOnlyOneByte(s)) return -1;
  v8__String__WriteOneByte_v2(s, p->isolate, 0, (uint32_t)len, out, 0);
  return len;
}

/* Lists and objects */
void put(Page *p, const X *object, const char *name, const X *v) { v8__Object__CreateDataProperty(object, p->context, text_of(p, name, strlen(name)), v); }
uint32_t cyv8_array(uint64_t page, const Value *items, size_t n) {
  Page *p = page_in(page);
  const X *few[32], **at = n > 32 ? malloc(n * sizeof *at) : few;
  for (size_t i = 0; i < n; i++) at[i] = local_of(p, &items[i]);
  uint32_t id = list_add(&p->locals, v8__Array__New_with_elements(p->isolate, at, n));
  if (at != few) free(at);
  return id;
}
uint32_t cyv8_plain(uint64_t page) { Page *p = page_in(page); return list_add(&p->locals, v8__Object__New(p->isolate)); }
void cyv8_put(uint64_t page, const Value *object, const char *name, size_t len, const Value *v) {
  Page *p = page_in(page);
  if (object->tag == OBJECT) v8__Object__CreateDataProperty(local_of(p, object), p->context, text_of(p, name, len), local_of(p, v));
}
static uint32_t length_of(const Value *list, const X *a) { return list->tag == OBJECT && v8__Value__IsArray(a) ? v8__Array__Length(a) : 0; }
/* Both answer how long the list is, and write nothing if it does not fit. */
uint32_t cyv8_items(uint64_t page, const Value *list, Value *out, size_t room) {
  Page *p = page_in(page);
  const X *a = local_of(p, list);
  uint32_t len = length_of(list, a);
  if (len <= room) for (uint32_t i = 0; i < len; i++) out[i] = value_of(p, v8__Object__GetIndex(a, p->context, i));
  return len;
}
/* `Iterate` is faster, but the handles it gives out are good only until it comes to the next. */
static int take_number(uint32_t i, const X *v, void *out) { ((double *)out)[i] = v8__Value__IsNumber(v) ? v8__Number__Value(v) : 0; return 2; }
uint32_t cyv8_numbers(uint64_t page, const Value *list, double *out, size_t room) {
  Page *p = page_in(page);
  const X *a = local_of(p, list);
  uint32_t len = length_of(list, a);
  if (len > 0 && len <= room) v8__Array__Iterate(a, p->context, take_number, out);
  return len;
}

/* Bytes: of a buffer, or of the part that a view looks at. Answers -1 for anything else. */
static int64_t bytes_in(const X *o, char **at) {
  *at = 0;
  size_t from = 0, len = 0;
  bool is_view = v8__Value__IsArrayBufferView(o);
  if (is_view) { from = v8__ArrayBufferView__ByteOffset(o); len = v8__ArrayBufferView__ByteLength(o); o = v8__ArrayBufferView__Buffer(o); }
  bool is_shared = v8__Value__IsSharedArrayBuffer(o);
  if (!is_shared && !v8__Value__IsArrayBuffer(o)) return -1;
  if (!is_view) len = is_shared ? v8__SharedArrayBuffer__ByteLength(o) : v8__ArrayBuffer__ByteLength(o);
  char *data = is_shared ? v8__SharedArrayBuffer__Data(o) : v8__ArrayBuffer__Data(o);
  if (data) *at = data + from;
  return (int64_t)len;
}
static int64_t bytes_at(Page *p, const Value *v, char **at) { return v->tag == OBJECT ? bytes_in(local_of(p, v), at) : -1; }
int64_t cyv8_bytes(uint64_t page, const Value *v, char *out, size_t room) {
  char *at; int64_t len = bytes_at(page_in(page), v, &at);
  if (len > 0 && (size_t)len <= room && at) memcpy(out, at, (size_t)len);
  return len;
}
uint32_t cyv8_buffer(uint64_t page, const char *bytes, size_t len) {
  Page *p = page_in(page);
  const X *b = v8__ArrayBuffer__New__with_byte_length(p->isolate, len);
  if (len) memcpy(v8__ArrayBuffer__Data(b), bytes, len);
  return list_add(&p->locals, b);
}

/* What another site has sent, on its way to whoever may use it.
 *
 * A page may run a script of another site and show its pictures, but not read them. The prelude, which
 * fetches both, is JavaScript in the page's own machine, and the page can replace everything that
 * JavaScript stands on. So the prelude gets such an answer sealed: an object with three fields that no
 * script can see. The first is what was sent, the second a note, and only the browser opens it. */
bool is_sealed(const X *v) { return v8__Value__IsObject(v) && v8__Object__InternalFieldCount(v) == 3; }
const X *seal(Page *p, const X *what, const X *note) {
  if (!p->envelope) {
    const X *t = v8__ObjectTemplate__New(p->isolate, 0);
    v8__ObjectTemplate__SetInternalFieldCount(t, 3);
    p->envelope = v8__Global__New(p->isolate, t);
  }
  const X *o = v8__ObjectTemplate__NewInstance(p->envelope, p->context);
  v8__Object__SetInternalField(o, 0, what); v8__Object__SetInternalField(o, 1, note);
  v8__Object__SetPrototype(o, p->context, v8__Null(p->isolate));
  return o;
}
uint32_t cyv8_seal(uint64_t page, const Value *buffer, const char *note, size_t len) {
  Page *p = page_in(page);
  return list_add(&p->locals, seal(p, local_of(p, buffer), text_of(p, note, len)));
}
static const X *opened(Page *p, const Value *v, int field) {
  const X *o = v->tag == OBJECT ? local_of(p, v) : 0;
  return o && is_sealed(o) ? v8__Object__GetInternalField(o, field) : 0;
}
/* The bytes of what is sealed. Answers how many there are, or -1 if it is nothing of the kind. */
int64_t cyv8_unseal(uint64_t page, const Value *v, char *out, size_t room) {
  char *at; const X *o = opened(page_in(page), v, 0);
  if (!o || v8__Value__IsString(o)) return -1;
  int64_t len = bytes_in(o, &at);
  if (len > 0 && (size_t)len <= room && at) memcpy(out, at, (size_t)len);
  return len;
}
/* The note about it, or with `is_text` a text that was sealed. The highest number if it is nothing of the kind. */
uint32_t cyv8_seal_text(uint64_t page, const Value *v, bool is_text) {
  Page *p = page_in(page);
  const X *o = opened(p, v, is_text ? 0 : 1);
  return o && v8__Value__IsString(o) ? list_add(&p->locals, o) : UINT32_MAX;
}

/* What it is, by the letters that src/js/value.blood knows. */
uint32_t cyv8_kind(uint64_t page, const Value *v) {
  Page *p = page_in(page);
  if (v->tag != OBJECT) return 0;
  const X *o = local_of(p, v);
  return v8__Value__IsFunction(o) ? 'f' : v8__Value__IsNativeError(o) ? 'e' : v8__Value__IsArray(o) ? 'a' : 'o';
}
uint32_t cyv8_error(uint64_t page, uint32_t kind, const char *text, size_t len) {
  Page *p = page_in(page);
  const X *s = text_of(p, text, len);
  return list_add(&p->locals, kind == 1 ? v8__Exception__TypeError(s) : kind == 2 ? v8__Exception__RangeError(s) : kind == 3 ? v8__Exception__SyntaxError(s) : v8__Exception__Error(s));
}

/* Nodes and surfaces */
static void gone(const X *info) {
  Page *p = page_of(v8__WeakCallbackInfo__GetIsolate(info));
  uintptr_t word = (uintptr_t)v8__WeakCallbackInfo__GetParameter(info);
  List *l = &p->things[word & 2 ? 0 : 1]; uint32_t n = (uint32_t)(word >> 3);
  if (n < l->len && l->at[n]) { v8__Global__Reset(l->at[n]); l->at[n] = 0; }
  if (p->dead_len == p->dead_room) { p->dead_room = p->dead_room ? p->dead_room * 2 : 64; p->dead = realloc(p->dead, p->dead_room * sizeof *p->dead); }
  p->dead[p->dead_len++] = (uint32_t)word;
}
bool cyv8_has_thing(uint64_t page, const Value *v) { List *l = &((Page *)page)->things[v->tag - NODE]; return v->id < l->len && l->at[v->id]; }
/* The number of the thing times 8, plus 2 for a node or 4 for a surface. */
void mark_thing(const X *o, uintptr_t word) {
  v8__Object__SetAlignedPointerInInternalField(o, 0, (void *)word, 0);
  v8__Object__SetAlignedPointerInInternalField(o, 1, 0, 0);
}
void cyv8_new_thing(uint64_t page, const Value *v, const Value *proto) {
  Page *p = page_in(page);
  uintptr_t word = (uintptr_t)v->id << 3 | (v->tag == NODE ? 2 : 4);
  const X *o = v8__ObjectTemplate__NewInstance(p->template, p->context);
  mark_thing(o, word);
  if (proto->tag == OBJECT) v8__Object__SetPrototype(o, p->context, local_of(p, proto));
  List *l = &p->things[v->tag - NODE];
  while (l->len <= v->id) list_add(l, 0);
  l->at[v->id] = v->tag == NODE ? v8__Global__New(p->isolate, o) : v8__Global__NewWeak(p->isolate, o, (void *)word, gone);
}
/* Looks for garbage while no script runs. `trees` are the nodes that are not on the page and that
 * scripts have seen: how many a tree has, then the numbers of these, and so on. From a node a script
 * gets to all others of its tree, so either all of them stay or none. For V8 to see that, they hold
 * on to one another while it looks, and we let go. */
static void hold_trees(Page *p, const uint32_t *trees, size_t n, bool are_loose) {
  for (size_t i = 0; i < n; i += trees[i] + 1) {
    uint64_t scope[8]; uint32_t count = trees[i]; List *l = &p->things[0];
    v8__HandleScope__CONSTRUCT(scope, p->isolate);
    const X *tie = are_loose && count > 1 ? v8__Array__New(p->isolate, (int)count) : v8__Undefined(p->isolate);
    for (uint32_t k = 0; k < count; k++) {
      uint32_t node = trees[i + 1 + k];
      const X *old = l->at[node];
      if (!old) continue;
      const X *o = v8__Local__New(p->isolate, old);
      if (count > 1) { if (are_loose) v8__Object__SetIndex(tie, p->context, k, o); v8__Object__SetInternalField(o, 1, tie); }
      l->at[node] = are_loose ? v8__Global__NewWeak(p->isolate, o, (void *)((uintptr_t)node << 3 | 2), gone) : v8__Global__New(p->isolate, o);
      v8__Global__Reset(old);
    }
    v8__HandleScope__DESTRUCT(scope);
  }
}
void cyv8_tidy(uint64_t page, const uint32_t *trees, size_t n) {
  Page *p = page_in(page);
  cyv8_fresh(page, 0, 0);
  hold_trees(p, trees, n, true);
  v8__Isolate__LowMemoryNotification(p->isolate);
  hold_trees(p, trees, n, false);
}
/* Numbers of things that no script can reach any more, times 8, plus 2 for a node or 4 for a surface. */
uint32_t cyv8_dead(uint64_t page, uint32_t *out, size_t room) {
  Page *p = (Page *)page;
  uint32_t n = p->dead_len < room ? p->dead_len : (uint32_t)room;
  p->dead_len -= n;
  if (n) memcpy(out, p->dead + p->dead_len, n * sizeof *out);
  return n;
}
/* So much more, or less, is held by objects for which V8 does not count it. */
void weigh(Page *p, int64_t bytes) { p->weight += bytes; v8__Isolate__AdjustAmountOfExternalAllocatedMemory(p->isolate, bytes); }
void cyv8_weigh(uint64_t page, int64_t bytes) { weigh(page_in(page), bytes); }
