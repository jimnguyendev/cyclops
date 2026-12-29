// macOS reads MallocLargeCache before main. Disable the cache for page workloads
// so freed large allocations can be returned to the OS. Respect an explicit
// setting, including an empty one. The same check prevents a second restart.
#ifdef __APPLE__
#include <crt_externs.h>
#include <mach-o/dyld.h>
#include <stdlib.h>
#include <unistd.h>
#endif

void cy_restart_for_allocator(void) {
#ifdef __APPLE__
    if (getenv("MallocLargeCache") != NULL) return;
    const char *path = _dyld_get_image_name(0);
    char ***argv = _NSGetArgv();
    if (!path || !argv || !*argv) return;
    if (setenv("MallocLargeCache", "0", 0) != 0) return;
    // Preserve the PID, arguments and open descriptors. If exec fails, keep running.
    execv(path, *argv);
#endif
}
