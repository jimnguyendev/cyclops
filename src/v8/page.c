/* Pages: how they begin and end, and how Blood and a script take turns. */
#define _GNU_SOURCE /* for RTLD_NEXT and pthread_getattr_np */
#include "page.h"
#include <dlfcn.h>
#ifndef __APPLE__
#include <link.h>
#endif
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define USUAL_LANGUAGE "en-US"
static X *platform;
uint64_t cyv8_open(uint64_t most_memory, bool is_model);
static __thread Page *inside; /* whose isolate this thread has entered */

void cyv8_start(const char *flags) {
  v8__V8__SetFlagsFromString(flags, strlen(flags));
  icu_set_default_locale(USUAL_LANGUAGE); /* what `navigator.language` says as well */
  v8__V8__InitializePlatform(platform = v8__Platform__NewDefaultPlatform(1, false));
  v8__V8__Initialize();
  find_image();
}
Page *page_of(X *isolate) { return v8__Isolate__GetData(isolate, 0); }
Page *page_in(uint64_t page) {
  Page *p = (Page *)page;
  if (inside != p) {
    if (inside) v8__Isolate__Exit(inside->isolate);
    v8__Isolate__Enter(p->isolate);
    inside = p;
  }
  return p;
}

/* The language of numbers and dates that a script names none for. V8 asks for it once per isolate and then
 * remembers, but whom it asks is there for the whole program. So one page at a time changes that, has V8
 * ask, and puts it back. A name is at most as long as a `std::string` holds without memory of its own. */
static pthread_mutex_t speaking = PTHREAD_MUTEX_INITIALIZER;
static void learn_language(X *isolate, const char *name) {
  pthread_mutex_lock(&speaking);
  icu_set_default_locale(name);
  v8__Isolate__ForgetLocale(isolate);
  (void)v8__Isolate__GetLocale(isolate);
  icu_set_default_locale(USUAL_LANGUAGE);
  pthread_mutex_unlock(&speaking);
}
void cyv8_speak(uint64_t page, const char *name, size_t len) {
  char text[23] = USUAL_LANGUAGE;
  if (len >= sizeof text) return;
  if (len) { memcpy(text, name, len); text[len] = 0; }
  learn_language(page_in(page)->isolate, text);
}

/* Turns */

static void caught(Page *p, const X *tried, const X *v) {
  p->what = v ? DONE : THREW;
  if (!v && !v8__TryCatch__HasTerminated(tried)) v = v8__TryCatch__Exception(tried);
  p->note.value = value_of(p, v);
}
/* Does one thing that Blood asked for. A script in it may ask Blood for something in turn. */
static void obey(Page *p) {
  Command c = p->command;
  uint64_t tried[16];
  p->depth++;
  v8__TryCatch__CONSTRUCT(tried, p->isolate);
  const X *v = 0;
  switch (c.kind) {
    case CALL: {
      const X *few[16], **args = c.count > 16 ? malloc((size_t)c.count * sizeof *args) : few, *f = local_of(p, c.f), *self = local_of(p, c.self);
      for (int i = 0; i < c.count; i++) args[i] = local_of(p, &c.args[i]);
      if (v8__Value__IsFunction(f)) v = v8__Function__Call(f, p->context, self, c.count, args);
      else fail_with(p->isolate, "This is not a function");
      if (args != few) free(args);
      break;
    }
    case LOAD: v = shared_text(p, c.text, c.len); v = load_script(p, v ? v : text_of(p, c.text, c.len), text_of(p, c.name, c.name_len)); break;
    case TO_TEXT: v = v8__Value__ToString(local_of(p, c.f), p->context); break;
    case TO_NUMBER: v = v8__Value__ToNumber(local_of(p, c.f), p->context); break;
    case GET: v = c.f->tag >= OBJECT ? v8__Object__Get(local_of(p, c.f), p->context, text_of(p, c.name, c.name_len)) : v8__Undefined(p->isolate); break;
    case ASIDE: { const X *made = new_context(p, 0); if (made) p->aside = v8__Global__New(p->isolate, made); } v = v8__Undefined(p->isolate); break;
    case JOBS:
      v8__Isolate__PerformMicrotaskCheckpoint(p->isolate);
      if (p->depth == 1) while (v8__Platform__PumpMessageLoop(platform, p->isolate, false)) v8__Isolate__PerformMicrotaskCheckpoint(p->isolate);
      v = v8__Undefined(p->isolate);
  }
  caught(p, tried, v);
  v8__TryCatch__DESTRUCT(tried);
  p->depth--;
}
static void life(void *about) { for (Page *p = about;; fiber_leave(&p->fiber)) obey(p); }

/* The script waits here for Blood. Answers false if it is to fail with `out`. */
bool ask_blood(Page *p, const X **out) {
  bool rests = p->what == WAITS;
  for (;;) {
    if (rests) watch_rest(p);
    fiber_leave(&p->fiber);
    if (rests) watch_go_on(p);
    if (p->command.kind == ANSWER) break;
    obey(p);
  }
  *out = local_of(p, p->command.f);
  return !p->command.threw;
}
void on_native(const X *info) {
  Page *p = page_of(v8__FunctionCallbackInfo__GetIsolate(info));
  int n = v8__FunctionCallbackInfo__Length(info);
  uint32_t height = p->locals.len;
  Value few[12], *args = n > 12 ? malloc((size_t)n * sizeof *args) : few;
  for (int i = 0; i < n; i++) args[i] = value_of(p, v8__FunctionCallbackInfo__Get(info, i));
  p->args = args; p->what = NATIVE; p->note.native = (uint32_t)v8__Integer__Value(v8__FunctionCallbackInfo__Data(info)); p->note.count = (uint32_t)n;
  const X *v;
  if (ask_blood(p, &v)) answer(info, v); else if (!v8__Isolate__IsExecutionTerminating(p->isolate)) v8__Isolate__ThrowException(p->isolate, v);
  if (args != few) free(args);
  p->locals.len = height;
}
void answer(const X *info, const X *v) { uintptr_t *slot = v8__FunctionCallbackInfo__GetReturnValue(info); v8__ReturnValue__Value__Set(&slot, v); }

static uint32_t turn(Page *p, Command c, Note *out) {
  /* The outermost command is watched, with all that it leads to. */
  if (p->depth == 0) { p->is_stopped = p->is_full = 0; p->runs++; watch_begin(p); }
  p->command = c;
  fiber_go(&p->fiber);
  if (p->depth == 0) { watch_end(p); p->was_stopped |= p->is_stopped; if (p->is_stopped || p->is_full) v8__Isolate__CancelTerminateExecution(p->isolate); }
  *out = p->note;
  return (uint32_t)p->what;
}
uint32_t cyv8_call(uint64_t page, const Value *f, const Value *self, const Value *args, size_t n, Note *out) { return turn(page_in(page), (Command){ .kind = CALL, .f = f, .self = self, .args = args, .count = (int)n }, out); }
uint32_t cyv8_load(uint64_t page, const char *text, size_t len, const char *name, size_t name_len, Note *out) { return turn(page_in(page), (Command){ .kind = LOAD, .text = text, .len = len, .name = name, .name_len = name_len }, out); }
uint32_t cyv8_convert(uint64_t page, const Value *v, bool to_text, Note *out) { return turn(page_in(page), (Command){ .kind = to_text ? TO_TEXT : TO_NUMBER, .f = v }, out); }
uint32_t cyv8_get(uint64_t page, const Value *v, const char *name, size_t len, Note *out) { return turn(page_in(page), (Command){ .kind = GET, .f = v, .name = name, .name_len = len }, out); }
uint32_t cyv8_jobs(uint64_t page, Note *out) { return turn(page_in(page), (Command){ .kind = JOBS }, out); }
uint32_t cyv8_answer(uint64_t page, const Value *v, bool threw, Note *out) { return turn(page_in(page), (Command){ .kind = ANSWER, .f = v, .threw = threw }, out); }
void cyv8_args(uint64_t page, Value *out, size_t n) { memcpy(out, ((Page *)page)->args, n * sizeof *out); }

/* Promises that failed */

static void on_rejection(Rejection m) {
  Page *p = page_of(v8__Isolate__GetCurrent());
  if (m.event == 0) { list_add(&p->unhandled, v8__Global__New(p->isolate, m.promise)); return; }
  if (m.event != 1) return;
  for (uint32_t i = 0; i < p->unhandled.len; i++) if (p->unhandled.at[i] && v8__Data__EQ(p->unhandled.at[i], m.promise)) { v8__Global__Reset(p->unhandled.at[i]); p->unhandled.at[i] = 0; }
}
/* The next one: the promise and its reason. */
bool cyv8_unhandled(uint64_t page, Value *out, size_t room) {
  Page *p = page_in(page);
  for (uint32_t i = 0; i < p->unhandled.len; i++) {
    const X *g = p->unhandled.at[i];
    if (!g || room < 2) continue;
    p->unhandled.at[i] = 0;
    const X *promise = v8__Local__New(p->isolate, g);
    v8__Global__Reset(g);
    out[0] = value_of(p, promise); out[1] = value_of(p, v8__Promise__Result(promise));
    return true;
  }
  p->unhandled.len = 0;
  return false;
}

/* Beginning and end */

/* The collector also looks through the stack, from where it is to where the stack began. V8 knows of
 * one stack per thread, asks the system where that is, and stops the program if it ever finds itself
 * elsewhere. Our stacks may be anywhere. So V8 is told that every stack is as large as the memory,
 * and hears the truth just before it has to look. Nothing else in the program asks this. */
#ifdef __APPLE__
#define TOP 0x7fffffff0000
__attribute__((visibility("hidden"))) void *pthread_get_stackaddr_np(pthread_t thread) { return (void *)TOP; }
__attribute__((visibility("hidden"))) size_t pthread_get_stacksize_np(pthread_t thread) { return TOP - 0x10000; }
static char *thread_stack(void) {
  static void *(*ask)(pthread_t);
  if (!ask) ask = (void *(*)(pthread_t))dlsym(RTLD_NEXT, "pthread_get_stackaddr_np");
  return ask(pthread_self());
}
#else
#ifdef __aarch64__
#define TOP 0xffffffff0000
#else
#define TOP 0x7fffffff0000
#endif
__attribute__((visibility("hidden"))) int pthread_getattr_np(pthread_t thread, pthread_attr_t *said) {
  int bad = pthread_attr_init(said);
  return bad ? bad : pthread_attr_setstack(said, (void *)0x10000, TOP - 0x10000);
}
/* The first thread has the arguments of the program above its stack, and the others what is `__thread`.
 * That is not to be looked through, and V8 insists on it. */
extern void *__libc_stack_end;
static int find_own(struct dl_phdr_info *program, size_t size, void *found) { *(char **)found = program->dlpi_tls_data; return 1; }
static char *thread_stack(void) {
  static int (*ask)(pthread_t, pthread_attr_t *);
  if (!ask) ask = (int (*)(pthread_t, pthread_attr_t *))dlsym(RTLD_NEXT, "pthread_getattr_np");
  pthread_attr_t said; void *floor = 0; size_t size = 0;
  if (ask(pthread_self(), &said)) return 0;
  pthread_attr_getstack(&said, &floor, &size); pthread_attr_destroy(&said);
  char *end = (char *)floor + size, *first = __libc_stack_end, *own = 0;
  dl_iterate_phdr(find_own, &own);
  if (first > (char *)floor && first < end) end = first;
  if (own > (char *)floor && own < end) end = (char *)((uintptr_t)own & ~15ull);
  return end;
}
#endif
/* V8 takes it up when an isolate is entered. 0 is for what the function above says. */
static void stack_starts(X *isolate, char *start) {
  v8__Stack__SetStart(start);
  v8__Isolate__Enter(isolate);
  v8__Isolate__Exit(isolate);
  v8__Stack__SetStart(0);
}
static void before_collecting(X *isolate, int kind, int flags, void *page) {
  static __thread char *own;
  char *start = fiber_end(&((Page *)page)->fiber);
  if (!start) start = own ? own : (own = thread_stack());
  stack_starts(isolate, start);
}
/* Snapshotting also walks the embedder stack outside normal GC callbacks.
 * Keep the calling thread's real stack bound across any nested collections. */
static __thread X *snapshot_isolate;
void snapshot_stack(Page *p, bool active) {
  snapshot_isolate = active ? p->isolate : NULL;
  stack_starts(p->isolate, active ? thread_stack() : NULL);
}
static void after_collecting(X *isolate, int kind, int flags, void *page) {
  if (snapshot_isolate != isolate) stack_starts(isolate, 0);
}
static size_t nearly_full(void *about, size_t now, size_t first) {
  Page *p = about; (void)first;
  p->is_full = 1;
  v8__Isolate__TerminateExecution(p->isolate);
  return now + 256u * 1024 * 1024; /* for what happens until the script has ended */
}
/* A page that was made before anybody asked for one, for this thread. */
static __thread uint64_t prepared, prepared_for;
void cyv8_prepare(uint64_t most_memory) { if (!prepared) prepared = cyv8_open(prepared_for = most_memory, false); }

/* `is_model` is for a page that will be written down, see image.c. */
uint64_t cyv8_open(uint64_t most_memory, bool is_model) {
  if (prepared && !is_model && most_memory == prepared_for) { uint64_t page = prepared; prepared = 0; return page; }
  uint64_t params[20];
  if (v8__Isolate__CreateParams__SIZEOF() != sizeof params) return 0; /* a V8 that this file was not written for */
  Page *p = calloc(1, sizeof *p);
  if (!fiber_open(&p->fiber, 2 * 1024 * 1024, life, p)) { free(p); return 0; }
  v8__Isolate__CreateParams__CONSTRUCT(params);
  p->buffers = new_buffers(&p->store);
  params[12] = (uint64_t)p->buffers;
  v8__ResourceConstraints__ConfigureDefaultsFromHeapSize(&params[1], 0, (most_memory + 0x1ffffff) & ~(uint64_t)0x1ffffff); /* V8 takes whole blocks only */
  /* New objects get room for a whole page load. With less, V8 copies them while the page loads and holds both copies. */
  v8__ResourceConstraints__set_initial_young_generation_size_in_bytes(&params[1], 6 << 20);
  if (inside) { v8__Isolate__Exit(inside->isolate); inside = 0; } /* a model enters its own */
  begin_page(is_model); /* a model lets others in when it has been written down */
  bool is_copy = !is_model && use_image(params);
  p->isolate = is_model ? open_model(p, params) : v8__Isolate__New(params);
  if (!is_model) end_begin();
  v8__Isolate__SetData(p->isolate, 0, p);
  page_in((uint64_t)p);
  v8__Isolate__SetMicrotasksPolicy(p->isolate, 0);
  v8__Isolate__SetPromiseRejectCallback(p->isolate, on_rejection);
  if (!is_model) learn_language(p->isolate, USUAL_LANGUAGE);
  listen_for_modules(p);
  v8__Isolate__AddNearHeapLimitCallback(p->isolate, nearly_full, p);
  v8__Isolate__AddGCPrologueCallback(p->isolate, before_collecting, p, 7);
  v8__Isolate__AddGCEpilogueCallback(p->isolate, after_collecting, p, 7); /* all but the steps in between */
  v8__HandleScope__CONSTRUCT(p->scope, p->isolate);
  p->context = v8__Global__New(p->isolate, v8__Context__New(p->isolate, 0, 0, 0));
  v8__Context__Enter(p->context);
  /* Until here V8 worked on the stack of the thread, from now on it is on ours. */
  v8__Isolate__SetStackLimit(p->isolate, (uintptr_t)fiber_floor(&p->fiber));
  const X *t = v8__ObjectTemplate__New(p->isolate, 0);
  v8__ObjectTemplate__SetInternalFieldCount(t, 2);
  p->template = v8__Global__New(p->isolate, t);
  if ((p->is_copy = is_copy)) read_image(p);
  return (uint64_t)p;
}
static void let_go(List *l) { for (uint32_t i = 0; i < l->len; i++) if (l->at[i]) v8__Global__Reset(l->at[i]); free(l->at); }
void close_contents(Page *p) {
  code_write(p, true);
  end_profiler(p); free(p->profile);
  let_go(&p->globals); let_go(&p->things[0]); let_go(&p->things[1]); let_go(&p->unhandled);
  for (unsigned i = 0; i < 4; ++i) release_video(p, i);
  forget_modules(p); forget_memories(p);
  v8__Global__Reset(p->template);
  if (p->envelope) v8__Global__Reset(p->envelope);
  v8__Context__Exit(p->context); v8__Global__Reset(p->context);
  if (p->aside) v8__Global__Reset(p->aside);
  v8__HandleScope__DESTRUCT(p->scope);
  v8__Isolate__Exit(p->isolate); inside = 0;
}
void close_rest(Page *p) {
  v8__ArrayBuffer__Allocator__DELETE(p->buffers);
  fiber_close(&p->fiber);
  free(p->locals.at); free(p->spare); free(p->dead); free(p);
}
/* A script that still waits for an answer has scopes open on its stack, and V8 wants them closed in their
 * order. It is told to stop, and on its way out it closes them. */
static void end_waiting(Page *p) {
  Value none = { .tag = UNDEFINED }; Note note;
  for (int i = 0; p->depth > 0 && i < 100; i++) { v8__Isolate__TerminateExecution(p->isolate); turn(p, (Command){ .kind = ANSWER, .f = &none, .threw = true }, &note); }
}
void cyv8_close(uint64_t page) {
  Page *p = page_in(page);
  end_waiting(p);
  close_contents(p);
  v8__Isolate__Dispose(p->isolate);
  close_rest(p);
}
uint32_t cyv8_global(uint64_t page) { Page *p = page_in(page); return list_add(&p->locals, v8__Context__Global(p->context)); }
/* A page has a second world: the same machine, with objects of its own. No script of the page has a way
 * there, so what the page may not know is read there, see `src/js/foreign.blood`. Everything that Blood does
 * happens in the world that is in use. Answers 1 if the other one is new, and then it is empty, 2 if it was
 * there, and 0 if there is no room for it: then nothing has changed. */
static void change_world(Page *p) { const X *other = p->aside; p->aside = p->context; p->context = other; }
uint32_t cyv8_step_aside(uint64_t page, Note *out) {
  Page *p = page_in(page);
  bool is_new = !p->aside;
  if (is_new) turn(p, (Command){ .kind = ASIDE }, out);
  if (!p->aside) return 0;
  change_world(p); v8__Context__Enter(p->context);
  return is_new ? 1 : 2;
}
void cyv8_drop_aside(uint64_t page) { Page *p = page_in(page); if (p->aside) v8__Global__Reset(p->aside); p->aside = 0; }
void cyv8_step_back(uint64_t page) { Page *p = page_in(page); v8__Context__Exit(p->context); change_world(p); }

/* An object with the functions that only the prelude may use. */
uint32_t cyv8_host(uint64_t page) { Page *p = page_in(page); const X *o = v8__Object__New(p->isolate); install_host(p, o); return list_add(&p->locals, o); }
void cyv8_install(uint64_t page, const Value *host, const char *name, size_t len, uint32_t native) {
  Page *p = page_in(page);
  const X *s = text_of(p, name, len), *f = v8__Function__New(p->context, on_native, v8__Integer__New(p->isolate, (int32_t)native), 0, 0, 0);
  v8__Function__SetName(f, s);
  v8__Object__CreateDataProperty(local_of(p, host), p->context, s, f);
}

/* Of the last script: 0 if it came to its end, 1 or 2 as in `Page`, 3 if there was no more memory. */
uint32_t cyv8_why_stopped(uint64_t page) { Page *p = (Page *)page; return p->is_full ? 3 : (uint32_t)p->is_stopped; }
/* Whether a script was stopped since somebody asked this. */
bool cyv8_was_stopped(uint64_t page) { Page *p = (Page *)page; bool was = p->was_stopped; p->was_stopped = 0; return was; }
/* In use, taken from the system, buffers and the like, and the most there may be. */
void cyv8_memory(uint64_t page, uint64_t *out, size_t room) {
  size_t s[15]; Page *p = page_in(page);
  if (room < 4) return;
  v8__Isolate__GetHeapStatistics(p->isolate, s);
  out[0] = s[4]; out[1] = s[2]; out[2] = s[7] + s[6] + (size_t)p->weight; out[3] = s[5];
}
/* Nanoseconds since some moment, never going back. */
uint64_t cyv8_time(void) {
  struct timespec t;
#ifdef __APPLE__
  clock_gettime(CLOCK_UPTIME_RAW, &t);
#else
  clock_gettime(CLOCK_MONOTONIC, &t);
#endif
  return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_nsec;
}
