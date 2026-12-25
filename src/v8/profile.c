/* Where the time of scripts goes. V8 looks at the stack of the thread a thousand times a second, and
 * writes down what it saw as DevTools reads it. rusty_v8 leaves this out, so the names are of C++. */
#include "page.h"
#include <stdlib.h>
#include <string.h>

X *v8__CpuProfiler__New(X *isolate, int naming, int logging) CXX("_ZN2v811CpuProfiler3NewEPNS_7IsolateENS_22CpuProfilingNamingModeENS_23CpuProfilingLoggingModeE");
uint64_t v8__CpuProfiler__StartProfiling(X *, const X *title, bool samples) CXX("_ZN2v811CpuProfiler14StartProfilingENS_5LocalINS_6StringEEEb");
X *v8__CpuProfiler__StopProfiling(X *, const X *title) CXX("_ZN2v811CpuProfiler13StopProfilingENS_5LocalINS_6StringEEE");
void v8__CpuProfiler__Dispose(X *) CXX("_ZN2v811CpuProfiler7DisposeEv");
void v8__CpuProfile__Serialize(const X *, void *stream, int format) CXX("_ZNK2v810CpuProfile9SerializeEPNS_12OutputStreamENS0_19SerializationFormatE");

/* What C++ makes of a class with virtual functions: first the table of them, then the rest. */
typedef struct { const void *const *functions; char *text; size_t len, room; } Stream;
static void gone(Stream *s) {}
static int chunk(Stream *s) { return 65536; }
static int write_text(Stream *s, char *data, int n) {
  if (s->len + (size_t)n > s->room) {
    size_t room = (s->len + (size_t)n) * 2; char *text = realloc(s->text, room);
    if (!text) return 1;
    s->text = text; s->room = room;
  }
  memcpy(s->text + s->len, data, (size_t)n);
  s->len += (size_t)n;
  return 0;
}
static int write_heap(Stream *s, void *data, int n) { return 1; }
static const void *const functions[] = { gone, gone, gone, chunk, write_text, write_heap };

void end_profiler(Page *p) {
  if (!p->profiler) return;
  v8__CpuProfiler__StopProfiling(p->profiler, text_of(p, "", 0)); /* or its thread would go on without it */
  v8__CpuProfiler__Dispose(p->profiler);
  p->profiler = 0;
}
void cyv8_profile(uint64_t page) {
  Page *p = page_in(page);
  if (p->profiler) return;
  p->profiler = v8__CpuProfiler__New(p->isolate, 1, 0);
  v8__CpuProfiler__StartProfiling(p->profiler, text_of(p, "", 0), true);
}
/* Ends the profile and says how long it is as JSON; 0 if there was none. */
uint64_t cyv8_profile_end(uint64_t page) {
  Page *p = page_in(page);
  if (!p->profiler) return 0;
  Stream s = { functions };
  X *profile = v8__CpuProfiler__StopProfiling(p->profiler, text_of(p, "", 0));
  if (profile) v8__CpuProfile__Serialize(profile, &s, 0);
  end_profiler(p);
  free(p->profile);
  p->profile = s.text;
  return s.len;
}
void cyv8_profile_text(uint64_t page, char *out, size_t n) {
  Page *p = (Page *)page;
  if (p->profile) memcpy(out, p->profile, n);
  free(p->profile);
  p->profile = 0;
}
