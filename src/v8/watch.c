/* Stopping scripts from outside: those that take too long, and those whose owner wants the thread.
 *
 * A page is in the list while a script of it runs. One thread looks at the list from time to time,
 * and sleeps for good while nothing runs that has a limit. */
#include "page.h"
#include <pthread.h>
#include <stdlib.h>
#include <time.h>

#define WORDS 2048 /* leashes; a name takes the word at its place, and names are not used twice */
#define LOOK_NS 100000000u

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t work = PTHREAD_COND_INITIALIZER;
static Page *running;
static bool is_asleep, is_there;

static void *watch(void *none) {
  int quiet = 0;
  pthread_mutex_lock(&lock);
  for (;;) {
    uint64_t now = cyv8_time(); bool any = false;
    for (Page *p = running; p; p = p->next) if (p->until) {
      any = true;
      if (now > p->until && !p->is_stopped) { p->is_stopped = 1; v8__Isolate__TerminateExecution(p->isolate); }
    }
    quiet = any ? 0 : quiet + 1;
    if (quiet > 10) { is_asleep = true; while (is_asleep) pthread_cond_wait(&work, &lock); quiet = 0; }
    pthread_mutex_unlock(&lock);
    nanosleep(&(struct timespec){ 0, LOOK_NS }, 0);
    pthread_mutex_lock(&lock);
  }
  return none;
}
static bool is_pulled(Page *p) { return p->leash && *p->leash == p->leash_name; }

/* A script of the page begins, or has come to its end. */
void watch_begin(Page *p) {
  pthread_mutex_lock(&lock);
  p->until = p->limit_ms ? cyv8_time() + p->limit_ms * 1000000 : 0;
  p->next = running; running = p;
  if (is_pulled(p)) { p->is_stopped = 2; v8__Isolate__TerminateExecution(p->isolate); }
  if (p->until && !is_there) { pthread_t t; is_there = pthread_create(&t, 0, watch, 0) == 0; if (is_there) pthread_detach(t); }
  if (p->until && is_asleep) { is_asleep = false; pthread_cond_signal(&work); }
  pthread_mutex_unlock(&lock);
}
void watch_end(Page *p) {
  pthread_mutex_lock(&lock);
  for (Page **at = &running; *at; at = &(*at)->next) if (*at == p) { *at = p->next; break; }
  pthread_mutex_unlock(&lock);
}
/* No script of the page may run longer than this without a pause; 0 for no limit. */
void cyv8_limit(uint64_t page, uint64_t ms) { ((Page *)page)->limit_ms = ms; }

uint64_t cyv8_leashes(void) { return (uint64_t)calloc(WORDS, sizeof(uint64_t)); }
void cyv8_tie(uint64_t page, uint64_t words, uint64_t name) { Page *p = (Page *)page; p->leash = words ? (uint64_t *)words + name % WORDS : 0; p->leash_name = name; }
/* All pages with this name stop, and run nothing more. */
void cyv8_pull(uint64_t words, uint64_t name) {
  if (!words) return;
  pthread_mutex_lock(&lock);
  ((uint64_t *)words)[name % WORDS] = name;
  for (Page *p = running; p; p = p->next) if (is_pulled(p)) { p->is_stopped = 2; v8__Isolate__TerminateExecution(p->isolate); }
  pthread_mutex_unlock(&lock);
}
