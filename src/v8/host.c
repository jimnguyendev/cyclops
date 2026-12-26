/* What the prelude asks of V8 itself: to run scripts and modules, and to look into values in ways
 * that JavaScript has no words for. None of it needs Blood. */
#include "page.h"
#include <stdlib.h>
#include <string.h>

bool simdutf__validate_utf8(const char *, size_t);

void fail_with(X *isolate, const char *text) { v8__Isolate__ThrowException(isolate, v8__Exception__TypeError(v8__String__NewFromUtf8(isolate, text, 0, -1))); }
static bool is_text(const X *v, Page *p, const char *text) {
  char own[24]; size_t n = strlen(text);
  if (!v8__Value__IsString(v) || (size_t)v8__String__Length(v) != n || n > sizeof own) return false;
  return v8__String__WriteUtf8_v2(v, p->isolate, own, sizeof own, 0, 0) == n && !memcmp(own, text, n);
}
/* The bytes of a buffer or of a view of one. */
static char *bytes_of(const X *o, size_t *len) {
  size_t from = 0; bool is_view = v8__Value__IsArrayBufferView(o);
  if (is_view) { from = v8__ArrayBufferView__ByteOffset(o); *len = v8__ArrayBufferView__ByteLength(o); o = v8__ArrayBufferView__Buffer(o); }
  bool is_shared = v8__Value__IsSharedArrayBuffer(o);
  if (!is_shared && !v8__Value__IsArrayBuffer(o)) return 0;
  if (!is_view) *len = is_shared ? v8__SharedArrayBuffer__ByteLength(o) : v8__ArrayBuffer__ByteLength(o);
  char *data = is_shared ? v8__SharedArrayBuffer__Data(o) : v8__ArrayBuffer__Data(o);
  return data ? data + from : (char *)"";
}

/* Scripts */

static void source_of(uint64_t *source, const X *text, const X *name, bool is_module, X *code) {
  uint64_t origin[16];
  v8__ScriptOrigin__CONSTRUCT(origin, name, 0, 0, false, -1, 0, false, false, is_module, 0);
  v8__ScriptCompiler__Source__CONSTRUCT(source, text, origin, code);
}
/* A script, or a module. If V8 has seen it before, most of the work is done, see code.c. */
static const X *compile(Page *p, const X *context, const X *text, const X *name, bool is_module) {
  uint64_t source[64]; Code code;
  bool is_ours = v8__String__IsExternal(text); /* a part of the prelude */
  text = text_in_file(p, text);
  if (is_ours) code = (Code){0}; else code_find(p, &code, text, is_module);
  source_of(source, text, name, is_module, code.cached);
  int how = code.cached ? 1 : 0; /* to use the code or not */
  const X *made = is_module ? v8__ScriptCompiler__CompileModule(p->isolate, source, how, 0) : v8__ScriptCompiler__Compile(context, source, how, 0);
  code_used(p, &code, text, made);
  v8__ScriptCompiler__Source__DESTRUCT(source);
  free(code.at);
  return made;
}
static const X *load_in(Page *p, const X *context, const X *text, const X *name) {
  if (!text) { fail_with(p->isolate, "The script is too long"); return 0; }
  const X *script = compile(p, context, text, name, false);
  return script ? v8__Script__Run(script, context) : 0;
}
const X *load_script(Page *p, const X *text, const X *name) { return load_in(p, p->context, text, name); }
/* A script that the page may run but not read. Even what is wrong with it would say something about
 * it: other files than scripts can be asked for as well. So the error comes back sealed, as a text. */
static const X *load_closed(Page *p, const X *context, const X *text, const X *name) {
  uint64_t tried[16]; const X *error = 0;
  v8__TryCatch__CONSTRUCT(tried, p->isolate);
  if (!load_in(p, context, text, name)) {
    if (v8__TryCatch__HasTerminated(tried)) v8__TryCatch__ReThrow(tried);
    else {
      const X *m = v8__TryCatch__Message(tried);
      error = v8__Global__New(p->isolate, seal(p, m ? v8__Message__Get(m) : text_of(p, "Uncaught", 8), text_of(p, "error", 5)));
    }
  }
  v8__TryCatch__DESTRUCT(tried);
  return error;
}
/* load(text or file, name, window of a frame or nothing) answers the value of the script. A file, which may be sealed, answers nothing
 * or an error for `report`. */
static void load(Page *p, const X *info) {
  const X *text = v8__FunctionCallbackInfo__Get(info, 0), *name = v8__Value__ToString(v8__FunctionCallbackInfo__Get(info, 1), p->context);
  const X *window = v8__FunctionCallbackInfo__Get(info, 2), *context = v8__Value__IsObject(window) ? v8__Object__GetCreationContext(window) : p->context;
  bool is_closed = false, is_file = v8__Value__IsObject(text);
  if (is_sealed(text)) {
    char kind[2] = {0}; const X *note = v8__Object__GetInternalField(text, 1);
    v8__String__WriteUtf8_v2(note, p->isolate, kind, 2, 0, 0);
    if (kind[1] != 'c') return; /* asked for as something else */
    is_closed = kind[0] != 'o';
    text = v8__Object__GetInternalField(text, 0);
  }
  if (v8__Value__IsObject(text)) {
    size_t len = 0; char *bytes = bytes_of(text, &len);
    if (!bytes) return;
    if (len >= 3 && !memcmp(bytes, "\xef\xbb\xbf", 3)) { bytes += 3; len -= 3; }
    text = text_of(p, bytes, len);
  } else text = v8__Value__ToString(text, p->context);
  if (!text || !name || !context) return;
  if (is_closed) {
    const X *error = load_closed(p, context, text, name);
    if (error) { answer(info, error); v8__Global__Reset(error); }
    return;
  }
  const X *v = load_in(p, context, text, name);
  if (v && !is_file) answer(info, v);
}

/* frameWindow(old one or nothing): the global object of a context with nothing in it but JavaScript, for a
 * frame. An old one goes on as the new one, and what was in it is out of its reach. */
static void new_window(Page *p, const X *info) {
  const X *old = v8__FunctionCallbackInfo__Get(info, 0), *c = v8__Value__IsObject(old) ? v8__Object__GetCreationContext(old) : 0;
  if (c) v8__Context__DetachGlobal(c); else old = 0;
  c = new_context(p, old);
  if (!c) return;
  v8__Context__SetSecurityToken(c, v8__Context__GetSecurityToken(p->context)); /* each may look into the other */
  answer(info, v8__Context__Global(c));
}

/* fromCaller(f): a function that calls `f` with the window of the script that called it, and what it was given. */
void on_caller(const X *info) {
  X *isolate = v8__FunctionCallbackInfo__GetIsolate(info); Page *p = page_of(isolate);
  int n = v8__FunctionCallbackInfo__Length(info);
  const X *few[8], **args = n > 7 ? malloc((size_t)(n + 1) * sizeof *args) : few;
  args[0] = v8__Context__Global(v8__Isolate__GetIncumbentContext(isolate));
  for (int i = 0; i < n; i++) args[i + 1] = v8__FunctionCallbackInfo__Get(info, i);
  const X *v = v8__Function__Call(v8__FunctionCallbackInfo__Data(info), p->context, v8__FunctionCallbackInfo__This(info), n + 1, args);
  if (v) answer(info, v);
  if (args != few) free(args);
}
static void from_caller(Page *p, const X *info) {
  const X *f = v8__Function__New(p->context, on_caller, v8__FunctionCallbackInfo__Get(info, 0), 0, 0, 0);
  v8__Function__SetName(f, v8__Value__ToString(v8__FunctionCallbackInfo__Get(info, 1), p->context));
  answer(info, f);
}

/* parses(text) tells whether V8 can read it as a script, and runs nothing. */
static void parses(Page *p, const X *info) {
  uint64_t tried[16], source[64]; const X *text = v8__Value__ToString(v8__FunctionCallbackInfo__Get(info, 0), p->context), *script = 0;
  v8__TryCatch__CONSTRUCT(tried, p->isolate);
  if (text) { source_of(source, text_in_file(p, text), text_of(p, "", 0), false, 0); script = v8__ScriptCompiler__Compile(p->context, source, 0, 0); v8__ScriptCompiler__Source__DESTRUCT(source); }
  v8__TryCatch__DESTRUCT(tried);
  answer(info, v8__Boolean__New(p->isolate, script != 0));
}

/* Modules: finding and fetching them is up to 65_modules.js. Here they have numbers. */

static void drop_one(Module *m) {
  if (m->module) v8__Global__Reset(m->module);
  if (m->value) v8__Global__Reset(m->value);
  free(m->needs); *m = (Module){0};
}
void forget_modules(Page *p) {
  for (uint32_t i = 0; i < p->modules_len; i++) drop_one(&p->modules[i]);
  free(p->modules);
  if (p->import_) v8__Global__Reset(p->import_);
  if (p->meta) v8__Global__Reset(p->meta);
}
static uint32_t add_module(Page *p, const X *module, int count) {
  if (p->modules_len == p->modules_room) { p->modules_room = p->modules_room ? p->modules_room * 2 : 32; p->modules = realloc(p->modules, p->modules_room * sizeof *p->modules); }
  p->modules[p->modules_len] = (Module){ v8__Global__New(p->isolate, module), 0, calloc((size_t)count + 1, sizeof(uint32_t)), count };
  return p->modules_len++;
}
static Module *module_at(Page *p, const X *info) {
  const X *n = v8__FunctionCallbackInfo__Get(info, 0);
  double i = v8__Value__IsNumber(n) ? v8__Number__Value(n) : -1;
  if (i >= 0 && i < p->modules_len && p->modules[(uint32_t)i].module) return &p->modules[(uint32_t)i];
  fail_with(p->isolate, "There is no such module");
  return 0;
}
/* The value of `with { type: ... }`, or an empty text. They come as name, value, place. */
static const X *type_in(Page *p, const X *attributes, int step) {
  for (int i = 0; i + 1 < v8__FixedArray__Length(attributes); i += step) if (is_text(v8__FixedArray__Get(attributes, i), p, "type")) return v8__FixedArray__Get(attributes, i + 1);
  return text_of(p, "", 0);
}
/* readModule(text, address) answers its number, then for each request the name and the type. */
static void read_module(Page *p, const X *info) {
  const X *m = compile(p, p->context, v8__FunctionCallbackInfo__Get(info, 0), v8__FunctionCallbackInfo__Get(info, 1), true);
  if (!m) return;
  const X *requests = v8__Module__GetModuleRequests(m);
  int n = v8__FixedArray__Length(requests);
  const X **out = malloc(((size_t)n * 2 + 1) * sizeof *out);
  out[0] = v8__Number__New(p->isolate, add_module(p, m, n));
  for (int i = 0; i < n; i++) {
    const X *r = v8__FixedArray__Get(requests, i);
    out[1 + i * 2] = v8__ModuleRequest__GetSpecifier(r);
    out[2 + i * 2] = type_in(p, v8__ModuleRequest__GetImportAttributes(r), 3);
  }
  answer(info, v8__Array__New_with_elements(p->isolate, out, (size_t)n * 2 + 1));
  free(out);
}
static const X *say_value(const X *context, const X *module) {
  Page *p = page_of(v8__Isolate__GetCurrent());
  const X *made;
  for (uint32_t i = 0; i < p->modules_len; i++) if (p->modules[i].module && v8__Data__EQ(p->modules[i].module, module)) v8__Module__SetSyntheticModuleExport(module, p->isolate, text_of(p, "default", 7), p->modules[i].value);
  made = v8__Promise__Resolver__New(context);
  v8__Promise__Resolver__Resolve(made, context, v8__Undefined(p->isolate));
  return v8__Promise__Resolver__GetPromise(made);
}
/* valueModule(address, value): one value under the name `default`. */
static void value_module(Page *p, const X *info) {
  const X *names[1] = { text_of(p, "default", 7) };
  uint32_t i = add_module(p, v8__Module__CreateSyntheticModule(p->isolate, v8__FunctionCallbackInfo__Get(info, 0), 1, names, say_value), 0);
  p->modules[i].value = v8__Global__New(p->isolate, v8__FunctionCallbackInfo__Get(info, 1));
  answer(info, v8__Number__New(p->isolate, i));
}
/* tieModule(number, numbers): what its requests stand for, in their order. */
static int tie_one(uint32_t i, const X *v, void *data) { Module *m = data; if ((int)i < m->count) m->needs[i] = (uint32_t)v8__Number__Value(v); return 2; }
static void tie_module(Page *p, const X *info) { Module *m = module_at(p, info); if (m) v8__Array__Iterate(v8__FunctionCallbackInfo__Get(info, 1), p->context, tie_one, m); }
static const X *resolve(const X *context, const X *name, const X *attributes, const X *asker) {
  Page *p = page_of(v8__Isolate__GetCurrent()); (void)context;
  for (uint32_t k = 0; k < p->modules_len; k++) {
    if (!p->modules[k].module || !v8__Data__EQ(p->modules[k].module, asker)) continue;
    const X *requests = v8__Module__GetModuleRequests(asker), *type = type_in(p, attributes, 3);
    for (int i = 0; i < p->modules[k].count; i++) {
      const X *r = v8__FixedArray__Get(requests, i);
      if (v8__Value__StrictEquals(v8__ModuleRequest__GetSpecifier(r), name) && v8__Value__StrictEquals(type_in(p, v8__ModuleRequest__GetImportAttributes(r), 3), type) && p->modules[p->modules[k].needs[i]].module) return p->modules[p->modules[k].needs[i]].module;
    }
  }
  fail_with(p->isolate, "The module was not read yet");
  return 0;
}
/* linkModule and runModule(number, window of a frame or nothing). */
static const X *context_in(Page *p, const X *info) { const X *w = v8__FunctionCallbackInfo__Get(info, 1), *c = v8__Value__IsObject(w) ? v8__Object__GetCreationContext(w) : 0; return c ? c : p->context; }
static void link_module(Page *p, const X *info) { Module *m = module_at(p, info); if (m) v8__Module__InstantiateModule(m->module, context_in(p, info), resolve, 0); }
/* Answers a promise. V8 ends the process over a module that is not linked (2). */
static void run_module(Page *p, const X *info) { Module *m = module_at(p, info); if (m && v8__Module__GetStatus(m->module) < 2) { fail_with(p->isolate, "The module is not linked"); return; } const X *v = m ? v8__Module__Evaluate(m->module, context_in(p, info)) : 0; if (v) answer(info, v); }
/* dropModule(number): the frame it ran in is gone. */
static void drop_module(Page *p, const X *info) { Module *m = module_at(p, info); if (m) drop_one(m); }
static void module_space(Page *p, const X *info) { Module *m = module_at(p, info); if (m) answer(info, v8__Module__GetModuleNamespace(m->module)); }

static const X *on_import(const X *context, const X *options, const X *from, const X *name, const X *attributes) {
  Page *p = page_of(v8__Isolate__GetCurrent()); (void)options;
  const X *args[4] = { name, from, type_in(p, attributes, 2), v8__Context__Global(context) };
  return p->import_ ? v8__Function__Call(p->import_, context, v8__Undefined(p->isolate), 4, args) : 0;
}
static void on_meta(const X *context, const X *module, const X *meta) {
  Page *p = page_of(v8__Isolate__GetCurrent());
  for (uint32_t i = 0; i < p->modules_len; i++) if (p->meta && p->modules[i].module && v8__Data__EQ(p->modules[i].module, module)) {
    const X *args[2] = { meta, v8__Number__New(p->isolate, i) };
    v8__Function__Call(p->meta, context, v8__Undefined(p->isolate), 2, args);
  }
}
/* onModules(import, meta): import(name, from, type, window) answers a promise, meta(object, number) fills in `import.meta`. */
static void on_modules(Page *p, const X *info) {
  p->import_ = v8__Global__New(p->isolate, v8__FunctionCallbackInfo__Get(info, 0));
  p->meta = v8__Global__New(p->isolate, v8__FunctionCallbackInfo__Get(info, 1));
}
void listen_for_modules(Page *p) {
  v8__Isolate__SetHostImportModuleDynamicallyCallback(p->isolate, on_import);
  v8__Isolate__SetHostInitializeImportMetaObjectCallback(p->isolate, on_meta);
}

/* Looking into values */

static void is_class(Page *p, const X *info) {
  const X *v = v8__FunctionCallbackInfo__Get(info, 0), *name = v8__FunctionCallbackInfo__Get(info, 1);
  static const struct { const char *name; bool (*is)(const X *); } all[] = {
    { "Error", v8__Value__IsNativeError }, { "RegExp", v8__Value__IsRegExp }, { "Date", v8__Value__IsDate }, { "Map", v8__Value__IsMap }, { "Set", v8__Value__IsSet }, { "Promise", v8__Value__IsPromise },
    { "ArrayBuffer", v8__Value__IsArrayBuffer }, { "SharedArrayBuffer", v8__Value__IsSharedArrayBuffer }, { "Module", v8__Value__IsWasmModuleObject }, { "Generator", v8__Value__IsGeneratorObject }, { "Proxy", v8__Value__IsProxy },
    { "Boxed", v8__Value__IsStringObject }, { "Boxed", v8__Value__IsNumberObject }, { "Boxed", v8__Value__IsBooleanObject }, { "Boxed", v8__Value__IsSymbolObject }, { "Boxed", v8__Value__IsBigIntObject },
  };
  bool found = false;
  if (v8__Value__IsObject(v)) {
    if (is_text(name, p, "Node")) { uint32_t height = p->locals.len; found = value_of(p, v).tag == NODE; p->locals.len = height; }
    else for (size_t i = 0; i < sizeof all / sizeof *all && !found; i++) found = is_text(name, p, all[i].name) && all[i].is(v);
  }
  answer(info, v8__Boolean__New(p->isolate, found));
}
/* promiseState(promise): a word and the value. */
static void promise_state(Page *p, const X *info) {
  const X *v = v8__FunctionCallbackInfo__Get(info, 0);
  if (!v8__Value__IsPromise(v)) return;
  int state = v8__Promise__State(v);
  const char *word = state == 0 ? "pending" : state == 1 ? "fulfilled" : "rejected";
  const X *out[2] = { text_of(p, word, strlen(word)), state == 0 ? v8__Undefined(p->isolate) : v8__Promise__Result(v) };
  answer(info, v8__Array__New_with_elements(p->isolate, out, 2));
}
/* sourceName(function): the address of the script it is from, or nothing for one that is no script's. */
static void source_name(Page *p, const X *info) {
  const X *f = v8__FunctionCallbackInfo__Get(info, 0); (void)p;
  uint64_t origin[16];
  if (!v8__Value__IsFunction(f) || v8__Function__ScriptId(f) <= 0) return;
  v8__Function__GetScriptOrigin(f, origin);
  const X *name = v8__ScriptOrigin__ResourceName(origin);
  if (name) answer(info, name);
}
/* moduleBytes(module): what it was compiled from. */
static void module_bytes(Page *p, const X *info) {
  const X *v = v8__FunctionCallbackInfo__Get(info, 0); size_t len = 0;
  if (!v8__Value__IsWasmModuleObject(v)) return;
  X *module = v8__WasmModuleObject__GetCompiledModule(v);
  const uint8_t *bytes = v8__CompiledWasmModule__GetWireBytesRef(module, &len);
  const X *b = v8__ArrayBuffer__New__with_byte_length(p->isolate, len);
  if (len) memcpy(v8__ArrayBuffer__Data(b), bytes, len);
  v8__CompiledWasmModule__DELETE(module);
  answer(info, b);
}
static void can_move(Page *p, const X *info) { const X *v = v8__FunctionCallbackInfo__Get(info, 0); answer(info, v8__Boolean__New(p->isolate, v8__Value__IsArrayBuffer(v) && v8__ArrayBuffer__IsDetachable(v))); }
static void encode_text(Page *p, const X *info) {
  const X *s = v8__Value__ToString(v8__FunctionCallbackInfo__Get(info, 0), p->context);
  if (!s) return;
  size_t len = (size_t)v8__String__Utf8Length(s, p->isolate);
  const X *b = v8__ArrayBuffer__New__with_byte_length(p->isolate, len);
  if (len) v8__String__WriteUtf8_v2(s, p->isolate, v8__ArrayBuffer__Data(b), len, 2, 0);
  answer(info, b);
}
/* decodeText(buffer, from, length, whether bad bytes are an error) */
static void decode_text(Page *p, const X *info) {
  size_t len = 0; char *bytes = bytes_of(v8__FunctionCallbackInfo__Get(info, 0), &len);
  double from = v8__Number__Value(v8__FunctionCallbackInfo__Get(info, 1)), count = v8__Number__Value(v8__FunctionCallbackInfo__Get(info, 2));
  if (!bytes || from < 0 || count < 0 || from + count > (double)len) { fail_with(p->isolate, "There are no such bytes"); return; }
  if (v8__Value__BooleanValue(v8__FunctionCallbackInfo__Get(info, 3), p->isolate) && !simdutf__validate_utf8(bytes + (size_t)from, (size_t)count)) { fail_with(p->isolate, "The encoded data was not valid for encoding utf-8"); return; }
  const X *s = text_of(p, bytes + (size_t)from, (size_t)count);
  if (s) answer(info, s); else fail_with(p->isolate, "The text is too long");
}

static void weigh_more(Page *p, const X *info) { weigh(p, (int64_t)v8__Number__Value(v8__FunctionCallbackInfo__Get(info, 0))); }
static void defer(Page *p, const X *info) { v8__Isolate__EnqueueMicrotask(p->isolate, v8__FunctionCallbackInfo__Get(info, 0)); }
static void run_jobs(Page *p, const X *info) { (void)info; v8__Isolate__PerformMicrotaskCheckpoint(p->isolate); }
/* park(request): the script stands still until Blood has the answer. */
static void park(Page *p, const X *info) {
  const X *v;
  p->what = WAITS; p->note.value = value_of(p, v8__FunctionCallbackInfo__Get(info, 0));
  if (ask_blood(p, &v)) answer(info, v);
}

typedef void (*Own)(Page *, const X *);
static const struct { const char *name; Own f; } OWN[] = {
  { "load", load }, { "frameWindow", new_window }, { "fromCaller", from_caller }, { "parses", parses }, { "readModule", read_module }, { "dropModule", drop_module }, { "valueModule", value_module }, { "tieModule", tie_module }, { "linkModule", link_module }, { "runModule", run_module },
  { "moduleSpace", module_space }, { "onModules", on_modules }, { "isClass", is_class }, { "promiseState", promise_state }, { "sourceName", source_name },
  { "canMove", can_move }, { "moduleBytes", module_bytes }, { "encodeText", encode_text }, { "decodeText", decode_text }, { "defer", defer }, { "runJobs", run_jobs }, { "park", park }, { "weigh", weigh_more },
};
void on_own(const X *info) { OWN[v8__Integer__Value(v8__FunctionCallbackInfo__Data(info))].f(page_of(v8__FunctionCallbackInfo__GetIsolate(info)), info); }
void install_host(Page *p, const X *host) {
  for (size_t i = 0; i < sizeof OWN / sizeof *OWN; i++) {
    const X *f = v8__Function__New(p->context, on_own, v8__Integer__New(p->isolate, (int32_t)i), 0, 0, 0);
    v8__Function__SetName(f, text_of(p, OWN[i].name, strlen(OWN[i].name)));
    put(p, host, OWN[i].name, f);
  }
}
