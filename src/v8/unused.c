/* Unused inspector callbacks and Rust host objects. */
#include <stdlib.h>
#ifdef __APPLE__ /* for the name of the time zone, which V8 gets from ICU */
__attribute__((visibility("hidden"))) void CFRelease(void) { abort(); }
__attribute__((visibility("hidden"))) void CFStringGetCString(void) { abort(); }
__attribute__((visibility("hidden"))) void CFStringGetLength(void) { abort(); }
__attribute__((visibility("hidden"))) void CFStringGetMaximumSizeForEncoding(void) { abort(); }
__attribute__((visibility("hidden"))) void CFTimeZoneCopyDefault(void) { abort(); }
__attribute__((visibility("hidden"))) void CFTimeZoneGetName(void) { abort(); }
#endif
void rusty_v8_RustObj_drop(void) { abort(); }
void rusty_v8_RustObj_get_name(void) { abort(); }
void rusty_v8_RustObj_trace(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__DROP(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnAllocatePages(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnDecommitPages(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnFreePages(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnPagesAllocated(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnRecommitPages(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnReleasePages(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__OnSetPermissions(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__PostDelayedTask(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__PostIdleTask(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__PostNonNestableDelayedTask(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__PostNonNestableTask(void) { abort(); }
void v8__Platform__CustomPlatform__BASE__PostTask(void) { abort(); }
void v8__ValueDeserializer__Delegate__GetSharedArrayBufferFromId(void) { abort(); }
void v8__ValueDeserializer__Delegate__GetWasmModuleFromId(void) { abort(); }
void v8__ValueDeserializer__Delegate__ReadHostObject(void) { abort(); }
void v8__ValueSerializer__Delegate__FreeBufferMemory(void) { abort(); }
void v8__ValueSerializer__Delegate__GetSharedArrayBufferId(void) { abort(); }
void v8__ValueSerializer__Delegate__GetWasmModuleTransferId(void) { abort(); }
void v8__ValueSerializer__Delegate__HasCustomHostObject(void) { abort(); }
void v8__ValueSerializer__Delegate__IsHostObject(void) { abort(); }
void v8__ValueSerializer__Delegate__ReallocateBufferMemory(void) { abort(); }
void v8__ValueSerializer__Delegate__ThrowDataCloneError(void) { abort(); }
void v8__ValueSerializer__Delegate__WriteHostObject(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__consoleAPIMessage(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__descriptionForValueSubtype(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__ensureDefaultContextInGroup(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__generateUniqueId(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__quitMessageLoopOnPause(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__resourceNameToUrl(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__runIfWaitingForDebugger(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__runMessageLoopOnPause(void) { abort(); }
void v8_inspector__V8InspectorClient__BASE__valueSubtype(void) { abort(); }
void v8_inspector__V8InspectorSession__Inspectable__BASE__DROP(void) { abort(); }
void v8_inspector__V8InspectorSession__Inspectable__BASE__get(void) { abort(); }
void v8_inspector__V8Inspector__Channel__BASE__flushProtocolNotifications(void) { abort(); }
void v8_inspector__V8Inspector__Channel__BASE__sendNotification(void) { abort(); }
void v8_inspector__V8Inspector__Channel__BASE__sendResponse(void) { abort(); }
