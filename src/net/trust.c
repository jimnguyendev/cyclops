/* Asking the system whom to trust, from outside the fence.
 *
 * On macOS that question goes to the same service that hands out the user's passwords, so a page must
 * not get to it. And the answer takes 0.2 s. So before the fence goes up the program starts itself a
 * second time, as `cyclops trust`: that one asks, writes down what it hears and is gone. A thread takes
 * it in meanwhile, and the first server that needs it finds it here. */
#include <errno.h>
#include <pthread.h>
#include <spawn.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static int line = -1;
static pid_t helper;
static uint8_t *heard;
static size_t size;
static pthread_t listener;
static bool is_listening;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER, door = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t asked = PTHREAD_COND_INITIALIZER;
static bool has_asked;

#ifdef __APPLE__
#include <crt_externs.h>
#include <mach-o/dyld.h>

/* Answers false if there is no way. */
static bool ask(void) {
  char path[4096]; uint32_t room = sizeof path; int ends[2];
  if (_NSGetExecutablePath(path, &room) || pipe(ends)) return false;
  posix_spawn_file_actions_t actions; posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, ends[1], 1);
  /* Nothing else that is open here is its business. */
  posix_spawnattr_t how; posix_spawnattr_init(&how); posix_spawnattr_setflags(&how, POSIX_SPAWN_CLOEXEC_DEFAULT);
  char *args[] = { path, "trust", 0 };
  bool ok = !posix_spawn(&helper, path, &actions, &how, args, *_NSGetEnviron());
  posix_spawn_file_actions_destroy(&actions); posix_spawnattr_destroy(&how);
  close(ends[1]);
  if (ok) line = ends[0]; else close(ends[0]);
  return ok;
}
#else
static bool ask(void) { return false; }
#endif

/* To start a program takes 3 ms, so that is done here too. */
static void *listen_to(void *unused) {
  (void)unused;
  bool has_helper = ask();
  pthread_mutex_lock(&door); has_asked = true; pthread_cond_signal(&asked); pthread_mutex_unlock(&door);
  if (!has_helper) return 0;
  size_t room = 0; ssize_t n = 1;
  while (n > 0) {
    if (size == room) { uint8_t *more = realloc(heard, room += 262144); if (!more) break; heard = more; }
    do n = read(line, heard + size, room - size); while (n < 0 && errno == EINTR);
    if (n > 0) size += (size_t)n;
  }
  close(line);
  waitpid(helper, 0, 0);
  return 0;
}

/* To be called when there may be more than one thread. On Linux it is a file that anybody may read. */
void cy_trust_ask(void) {
#ifdef __APPLE__
  is_listening = !pthread_create(&listener, 0, listen_to, 0);
#endif
}
/* Waits until the helper runs. After that no program has to be started any more. */
void cy_trust_asked(void) {
  if (!is_listening) return;
  pthread_mutex_lock(&door);
  while (!has_asked) pthread_cond_wait(&asked, &door);
  pthread_mutex_unlock(&door);
}

/* Waits for the helper and answers how much it had to say; writes it to `out` if there is room. */
size_t cy_trust_heard(uint8_t *out, size_t room) {
  pthread_mutex_lock(&lock);
  if (is_listening) { pthread_join(listener, 0); is_listening = false; }
  if (room >= size && size) memcpy(out, heard, size);
  size_t n = size;
  pthread_mutex_unlock(&lock);
  return n;
}

/* What the helper says. */
void cy_trust_say(const uint8_t *bytes, size_t len) {
  while (len) { ssize_t n = write(1, bytes, len); if (n < 0 && errno == EINTR) continue; if (n <= 0) return; bytes += n; len -= (size_t)n; }
}
