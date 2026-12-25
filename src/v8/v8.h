/* The part of V8 that the browser uses, as the C functions of rusty_v8 (its `src/binding.cc`).
 *
 * `X` stands for everything that belongs to V8 and that nobody here looks into. A `Local` of C++ is
 * a pointer to it: it stays good until the handle scope around it closes. */
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
typedef void X;
typedef int8_t Maybe; /* -1 for an exception, else false or true */
typedef struct { X *a, *b; } Two;

/* The machine as a whole */
X *v8__Platform__NewDefaultPlatform(int, bool);
bool v8__Platform__PumpMessageLoop(X *, X *, bool);
void v8__V8__InitializePlatform(X *);
void v8__V8__Initialize(void);
void v8__V8__SetFlagsFromString(const char *, size_t);
void v8__V8__SetFatalErrorHandler(void (*)(const char *, int, const char *));

/* Isolates and contexts */
void v8__Isolate__CreateParams__CONSTRUCT(X *);
size_t v8__Isolate__CreateParams__SIZEOF(void);
void v8__ResourceConstraints__ConfigureDefaultsFromHeapSize(X *, size_t, size_t);
void v8__ResourceConstraints__set_initial_young_generation_size_in_bytes(X *, size_t);
typedef struct { void *(*give)(void *, size_t), *(*give_dirty)(void *, size_t); void (*take_back)(void *, void *, size_t); void (*end)(void *); size_t (*most)(void *); } Allocator;
X *v8__ArrayBuffer__Allocator__NewRustAllocator(void *, const Allocator *);
void v8__ArrayBuffer__Allocator__DELETE(X *);
X *v8__Isolate__New(const X *);
X *v8__Isolate__GetCurrent(void);
/* Not in rusty_v8, so by the names that C++ has for `Isolate::SetStackLimit(uintptr_t)` and
 * `base::Stack::SetCurrentThreadStackStart(StackSlot)`. */
#ifdef __APPLE__
#define CXX(name) __asm__("_" name)
#else
#define CXX(name) __asm__(name)
#endif
void v8__Isolate__SetStackLimit(X *, uintptr_t) CXX("_ZN2v87Isolate13SetStackLimitEm");
void *v8__Stack__SetStart(void *) CXX("_ZN2v84base5Stack26SetCurrentThreadStackStartENS1_9StackSlotE");
void v8__Isolate__Enter(X *);
void v8__Isolate__Exit(X *);
void v8__Isolate__Dispose(X *);
void v8__Isolate__SetData(X *, uint32_t, void *);
void *v8__Isolate__GetData(X *, uint32_t);
void v8__Isolate__PerformMicrotaskCheckpoint(X *);
void v8__Isolate__SetMicrotasksPolicy(X *, int);
void v8__Isolate__EnqueueMicrotask(X *, const X *);
void v8__Isolate__TerminateExecution(X *);
void v8__Isolate__CancelTerminateExecution(X *);
bool v8__Isolate__IsExecutionTerminating(X *);
void v8__Isolate__LowMemoryNotification(X *);
int64_t v8__Isolate__AdjustAmountOfExternalAllocatedMemory(X *, int64_t);
bool v8__ArrayBuffer__IsDetachable(const X *);
void icu_set_default_locale(const char *);
void v8__Isolate__GetHeapStatistics(X *, size_t *);
void v8__Isolate__AddGCPrologueCallback(X *, void (*)(X *, int, int, void *), void *, int);
void v8__Isolate__AddGCEpilogueCallback(X *, void (*)(X *, int, int, void *), void *, int);
void v8__Isolate__AddNearHeapLimitCallback(X *, size_t (*)(void *, size_t, size_t), void *);
typedef struct { const X *promise; int event; const X *value; } Rejection;
void v8__Isolate__SetPromiseRejectCallback(X *, void (*)(Rejection));
void v8__Isolate__SetHostImportModuleDynamicallyCallback(X *, const X *(*)(const X *, const X *, const X *, const X *, const X *));
void v8__Isolate__SetHostInitializeImportMetaObjectCallback(X *, void (*)(const X *, const X *, const X *));
void v8__Isolate__SetCaptureStackTraceForUncaughtExceptions(X *, bool, int);
bool v8__Isolate__HasPendingBackgroundTasks(X *);
const X *v8__Isolate__ThrowException(X *, const X *);
void v8__HandleScope__CONSTRUCT(X *, X *);
void v8__HandleScope__DESTRUCT(X *);
const X *v8__Context__New(X *, const X *, const X *, X *);
void v8__Context__Enter(const X *);
void v8__Context__Exit(const X *);
const X *v8__Context__Global(const X *);

/* Handles that outlive a scope */
const X *v8__Global__New(X *, const X *);
const X *v8__Global__NewWeak(X *, const X *, void *, void (*)(const X *));
void v8__Global__Reset(const X *);
const X *v8__Local__New(X *, const X *);
void *v8__WeakCallbackInfo__GetParameter(const X *);
X *v8__WeakCallbackInfo__GetIsolate(const X *);

/* What a value is */
bool v8__Value__IsUndefined(const X *);
bool v8__Value__IsNull(const X *);
bool v8__Value__IsBoolean(const X *);
bool v8__Value__IsTrue(const X *);
bool v8__Value__IsNumber(const X *);
bool v8__Value__IsString(const X *);
bool v8__Value__IsSymbol(const X *);
bool v8__Value__IsBigInt(const X *);
bool v8__Value__IsObject(const X *);
bool v8__Value__IsFunction(const X *);
bool v8__Value__IsArray(const X *);
bool v8__Value__IsNativeError(const X *);
bool v8__Value__IsRegExp(const X *);
bool v8__Value__IsDate(const X *);
bool v8__Value__IsMap(const X *);
bool v8__Value__IsSet(const X *);
bool v8__Value__IsPromise(const X *);
bool v8__Value__IsWasmModuleObject(const X *);
X *v8__WasmModuleObject__GetCompiledModule(const X *);
const uint8_t *v8__CompiledWasmModule__GetWireBytesRef(X *, size_t *);
void v8__CompiledWasmModule__DELETE(X *);
bool v8__Value__IsProxy(const X *);
bool v8__Value__IsGeneratorObject(const X *);
bool v8__Value__IsStringObject(const X *);
bool v8__Value__IsNumberObject(const X *);
bool v8__Value__IsBooleanObject(const X *);
bool v8__Value__IsSymbolObject(const X *);
bool v8__Value__IsBigIntObject(const X *);
bool v8__Value__IsArrayBuffer(const X *);
bool v8__Value__IsSharedArrayBuffer(const X *);
bool v8__Value__IsArrayBufferView(const X *);
bool v8__Value__StrictEquals(const X *, const X *);
bool v8__Value__BooleanValue(const X *, X *);
const X *v8__Value__ToString(const X *, const X *);
const X *v8__Value__ToNumber(const X *, const X *);
const X *v8__Value__ToDetailString(const X *, const X *);

/* Values */
const X *v8__Undefined(X *);
const X *v8__Null(X *);
const X *v8__Boolean__New(X *, bool);
const X *v8__Number__New(X *, double);
double v8__Number__Value(const X *);
const X *v8__Integer__New(X *, int32_t);
int64_t v8__Integer__Value(const X *);
const X *v8__String__NewFromUtf8(X *, const char *, int, int);
const X *v8__String__NewExternalOneByteConst(X *, const void *);
const X *v8__String__NewExternalOneByte(X *, char *, size_t, void (*)(char *, size_t)); /* the last is called when nobody needs it any more */
const X *v8__String__NewExternalTwoByte(X *, uint16_t *, size_t, void (*)(uint16_t *, size_t));
bool v8__String__IsExternal(const X *);
const X *v8__String__NewFromOneByte(X *, const uint8_t *, int, int);
const X *v8__String__NewFromTwoByte(X *, const uint16_t *, int, int);
int v8__String__Length(const X *);
bool v8__String__ContainsOnlyOneByte(const X *);
int v8__String__Utf8Length(const X *, X *);
size_t v8__String__WriteUtf8_v2(const X *, X *, char *, size_t, int, size_t *);
typedef struct { const X *flat; const char *at; uint32_t len; bool is_one_byte; uint64_t rest[8]; } View; /* v8::String::ValueView */
void v8__String__ValueView__CONSTRUCT(View *, X *, const X *);
void v8__String__ValueView__DESTRUCT(View *);
void v8__String__WriteOneByte_v2(const X *, X *, uint32_t, uint32_t, uint8_t *, int);
const X *v8__Array__New(X *, int);
int v8__Object__SetIndex(const X *, const X *, uint32_t, const X *);
void v8__Object__SetInternalField(const X *, int, const X *);
const X *v8__Object__GetInternalField(const X *, int);
const X *v8__Array__New_with_elements(X *, const X *const *, size_t);
uint32_t v8__Array__Length(const X *);
bool v8__Array__Iterate(const X *, const X *, int (*)(uint32_t, const X *, void *), void *);
const X *v8__ArrayBuffer__New__with_byte_length(X *, size_t);
void *v8__ArrayBuffer__Data(const X *);
typedef struct { void *a, *b; } Shared_ptr; /* of C++ */
X *v8__ArrayBuffer__NewBackingStore__with_data(void *, size_t, void (*)(void *, size_t, void *), void *);
Shared_ptr std__shared_ptr__v8__BackingStore__CONVERT__std__unique_ptr(X *);
void std__shared_ptr__v8__BackingStore__reset(Shared_ptr *);
const X *v8__ArrayBuffer__New__with_backing_store(X *, const Shared_ptr *);
size_t v8__ArrayBuffer__ByteLength(const X *);
Maybe v8__ArrayBuffer__Detach(const X *, const X *);
bool v8__ArrayBuffer__IsDetachable(const X *);
void *v8__SharedArrayBuffer__Data(const X *);
size_t v8__SharedArrayBuffer__ByteLength(const X *);
const X *v8__ArrayBufferView__Buffer(const X *);
size_t v8__ArrayBufferView__ByteOffset(const X *);
size_t v8__ArrayBufferView__ByteLength(const X *);
const X *v8__Exception__Error(const X *);
const X *v8__Exception__TypeError(const X *);
const X *v8__Exception__RangeError(const X *);
const X *v8__Exception__SyntaxError(const X *);

/* Objects and functions */
const X *v8__Object__New(X *);
const X *v8__Object__GetIndex(const X *, const X *, uint32_t);
const X *v8__Object__Get(const X *, const X *, const X *);
Maybe v8__Object__Set(const X *, const X *, const X *, const X *);
Maybe v8__Object__CreateDataProperty(const X *, const X *, const X *, const X *);
Maybe v8__Object__SetPrototype(const X *, const X *, const X *);
int v8__Object__InternalFieldCount(const X *);
void *v8__Object__GetAlignedPointerFromInternalField(const X *, int, uint16_t);
void v8__Object__SetAlignedPointerInInternalField(const X *, int, void *, uint16_t);
const X *v8__ObjectTemplate__New(X *, const X *);
const X *v8__ObjectTemplate__NewInstance(const X *, const X *);
void v8__ObjectTemplate__SetInternalFieldCount(const X *, int);
const X *v8__Function__New(const X *, void (*)(const X *), const X *, int, int, int);
void v8__Function__SetName(const X *, const X *);
const X *v8__Function__Call(const X *, const X *, const X *, int, const X *const *);
int v8__Function__ScriptId(const X *);
X *v8__FunctionCallbackInfo__GetIsolate(const X *);
int v8__FunctionCallbackInfo__Length(const X *);
const X *v8__FunctionCallbackInfo__Get(const X *, int);
const X *v8__FunctionCallbackInfo__Data(const X *);
uintptr_t *v8__FunctionCallbackInfo__GetReturnValue(const X *);
void v8__ReturnValue__Value__Set(X *, const X *);
void v8__TryCatch__CONSTRUCT(X *, X *);
void v8__TryCatch__DESTRUCT(X *);
const X *v8__TryCatch__Exception(const X *);
const X *v8__TryCatch__Message(const X *);
const X *v8__TryCatch__ReThrow(X *);
const X *v8__Message__Get(const X *);
bool v8__TryCatch__HasTerminated(const X *);

/* Promises */
int v8__Promise__State(const X *);
const X *v8__Promise__Result(const X *);
bool v8__Promise__HasHandler(const X *);
void v8__Promise__MarkAsHandled(const X *);
const X *v8__Promise__Resolver__New(const X *);
const X *v8__Promise__Resolver__GetPromise(const X *);
Maybe v8__Promise__Resolver__Resolve(const X *, const X *, const X *);
Maybe v8__Promise__Resolver__Reject(const X *, const X *, const X *);

/* Scripts and modules */
void v8__ScriptOrigin__CONSTRUCT(X *, const X *, int, int, bool, int, const X *, bool, bool, bool, const X *);
const X *v8__ScriptOrigin__ResourceName(const X *);
void v8__Function__GetScriptOrigin(const X *, X *);
void v8__ScriptCompiler__Source__CONSTRUCT(X *, const X *, const X *, X *);
void v8__ScriptCompiler__Source__DESTRUCT(X *);
const X *v8__ScriptCompiler__Compile(const X *, X *, int, int);
const X *v8__ScriptCompiler__CompileModule(X *, X *, int, int);
const X *v8__Script__Run(const X *, const X *);
const X *v8__Module__GetModuleRequests(const X *);
int v8__Module__GetIdentityHash(const X *);
int v8__Module__GetStatus(const X *);
const X *v8__Module__GetException(const X *);
const X *v8__Module__GetModuleNamespace(const X *);
bool v8__Module__IsGraphAsync(const X *);
Maybe v8__Module__InstantiateModule(const X *, const X *, const X *(*)(const X *, const X *, const X *, const X *), const X *(*)(const X *, const X *, const X *, const X *));
const X *v8__Module__Evaluate(const X *, const X *);
const X *v8__Module__CreateSyntheticModule(X *, const X *, size_t, const X **, const X *(*)(const X *, const X *));
Maybe v8__Module__SetSyntheticModuleExport(const X *, X *, const X *, const X *);
const X *v8__ModuleRequest__GetSpecifier(const X *);
const X *v8__ModuleRequest__GetImportAttributes(const X *);
const X *v8__FixedArray__Get(const X *, int);
int v8__FixedArray__Length(const X *);
bool v8__Data__EQ(const X *, const X *);
