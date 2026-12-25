/* A trial: a page is an isolate with one context, and Blood lends it one function. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
typedef void X;
extern X *v8__Platform__NewDefaultPlatform(int, bool); extern void v8__V8__InitializePlatform(X *); extern void v8__V8__Initialize(void); extern void v8__V8__SetFlagsFromString(const char *, size_t);
extern void v8__Isolate__CreateParams__CONSTRUCT(X *); extern size_t v8__Isolate__CreateParams__SIZEOF(void);
extern X *v8__Isolate__New(const X *); extern void v8__Isolate__Enter(X *); extern void v8__Isolate__Exit(X *); extern void v8__Isolate__Dispose(X *); extern void v8__Isolate__PerformMicrotaskCheckpoint(X *);
extern void v8__HandleScope__CONSTRUCT(X *, X *); extern void v8__HandleScope__DESTRUCT(X *);
extern const X *v8__Context__New(X *, const X *, const X *, X *); extern void v8__Context__Enter(const X *); extern const X *v8__Context__Global(const X *);
extern const X *v8__Script__Compile(const X *, const X *, const X *); extern const X *v8__Script__Run(const X *, const X *);
extern const X *v8__String__NewFromUtf8(X *, const char *, int, int); extern int v8__String__Utf8Length(const X *, X *); extern size_t v8__String__WriteUtf8_v2(const X *, X *, char *, size_t, int, size_t *);
extern const X *v8__Value__ToString(const X *, const X *); extern const X *v8__Number__New(X *, double);
extern const X *v8__Function__New(const X *, void (*)(const X *), const X *, int, int, int); extern int8_t v8__Object__Set(const X *, const X *, const X *, const X *);
extern const X *v8__FunctionCallbackInfo__Get(const X *, int); extern uintptr_t *v8__FunctionCallbackInfo__GetReturnValue(const X *); extern X *v8__FunctionCallbackInfo__GetIsolate(const X *);
extern void v8__ReturnValue__Value__Set(X *, const X *);
extern void v8__TryCatch__CONSTRUCT(X *, X *); extern void v8__TryCatch__DESTRUCT(X *); extern const X *v8__TryCatch__Exception(const X *);
extern X *v8__ArrayBuffer__Allocator__NewDefaultAllocator(void);
extern void v8__ScriptOrigin__CONSTRUCT(X *, const X *, int, int, bool, int, const X *, bool, bool, bool, const X *);

typedef struct { X *isolate; const X *context; uint64_t scope[8]; } Page;
typedef double (*Ask)(double);
static Ask ask;
void cyv8_start(const char *flags, Ask f) { ask = f; v8__V8__SetFlagsFromString(flags, strlen(flags)); v8__V8__InitializePlatform(v8__Platform__NewDefaultPlatform(1, false)); v8__V8__Initialize(); }
extern double v8__Number__Value(const X *);
static void asked(const X *info) { X *i = v8__FunctionCallbackInfo__GetIsolate(info); uintptr_t *slot = v8__FunctionCallbackInfo__GetReturnValue(info); v8__ReturnValue__Value__Set(&slot, v8__Number__New(i, ask(v8__Number__Value(v8__FunctionCallbackInfo__Get(info, 0))))); }
uint64_t cyv8_open(void) {
  size_t size = v8__Isolate__CreateParams__SIZEOF(); if (size != 160) return size; /* small: a layout that this file does not know */
  uint64_t params[20]; v8__Isolate__CreateParams__CONSTRUCT(params); params[12] = (uint64_t)v8__ArrayBuffer__Allocator__NewDefaultAllocator();
  Page *p = calloc(1, sizeof *p); p->isolate = v8__Isolate__New(params); v8__Isolate__Enter(p->isolate); v8__HandleScope__CONSTRUCT(p->scope, p->isolate);
  p->context = v8__Context__New(p->isolate, 0, 0, 0); v8__Context__Enter(p->context);
  v8__Object__Set(v8__Context__Global(p->context), p->context, v8__String__NewFromUtf8(p->isolate, "ask", 0, 3), v8__Function__New(p->context, asked, 0, 1, 1, 0));
  v8__Isolate__Exit(p->isolate); return (uint64_t)p;
}
/* Answers the length of the text of the result; negative if it was thrown. */
int64_t cyv8_run(uint64_t page, const char *text, size_t len, char *out, size_t room) {
  Page *p = (Page *)page; uint64_t scope[8], caught[16], origin[8]; v8__Isolate__Enter(p->isolate); v8__HandleScope__CONSTRUCT(scope, p->isolate); v8__TryCatch__CONSTRUCT(caught, p->isolate);
  v8__ScriptOrigin__CONSTRUCT(origin, v8__String__NewFromUtf8(p->isolate, "x.js", 0, 4), 0, 0, false, -1, 0, false, false, false, 0);
  const X *script = v8__Script__Compile(p->context, v8__String__NewFromUtf8(p->isolate, text, 0, (int)len), origin), *v = script ? v8__Script__Run(script, p->context) : 0; int64_t sign = v ? 1 : -1;
  v8__Isolate__PerformMicrotaskCheckpoint(p->isolate); if (!v) v = v8__TryCatch__Exception(caught);
  const X *s = v8__Value__ToString(v, p->context); size_t n = s ? v8__String__WriteUtf8_v2(s, p->isolate, out, room, 0, 0) : 0;
  v8__TryCatch__DESTRUCT(caught); v8__HandleScope__DESTRUCT(scope); v8__Isolate__Exit(p->isolate); return sign * (int64_t)(n + 1);
}
