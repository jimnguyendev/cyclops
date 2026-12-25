/* What becomes of the browser when a tab cannot go on.
 *
 * Blood checks every index and every sum. When one is wrong it says so and ends the process, by calling
 * `_exit` with 101. For one page that is right, but the other tabs have done nothing wrong, and all of
 * them live in this process. So `_exit` is ours here. If the thread belongs to a house, the house falls
 * alone: its thread stops where it is for good, with all its memory, and the kernel tells the clients
 * (see src/cdp/fallen.blood). Nothing was overwritten, that is what the check was for, so the others
 * can go on.
 *
 * What still ends the process: a mistake in the kernel, and anything that C or V8 finds out about itself,
 * since then memory may be damaged. And a house that falls while it holds the lock of what all share. */
#define _GNU_SOURCE
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <sys/syscall.h>
#include <unistd.h>

enum { TRAP = 101 };

struct fallen { uint64_t house; _Atomic int is_heard; struct fallen *next; };
static _Atomic(struct fallen *) all;
static _Atomic int living;
static _Thread_local uint64_t house; /* 0 for the kernel, and for a program that shows one page */

/* This thread is that house from now on, or none any more. */
void cy_live_in(uint64_t number) { living += (number != 0) - (house != 0); house = number; }
int32_t cy_living(void) { return living; }

/* A house that has fallen, or 0. Each is told once. */
uint64_t cy_fallen(void) {
  struct fallen *first = atomic_load(&all);
  while (first && !atomic_compare_exchange_weak(&all, &first, first->next)) {}
  if (!first) return 0;
  uint64_t number = first->house;
  first->is_heard = 1;
  return number;
}

void cy_rest(void) { usleep(1000); }

_Noreturn void cy_leave(int32_t code) {
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
#ifdef __APPLE__
  syscall(SYS_exit, code);
#else
  syscall(SYS_exit_group, code);
#endif
  __builtin_trap();
}

_Noreturn void _exit(int code) {
  if (code == TRAP && house) {
    struct fallen me = { .house = house, .next = atomic_load(&all) }; /* stays, as this thread does */
    sigset_t every; sigfillset(&every); pthread_sigmask(SIG_BLOCK, &every, 0);
    cy_live_in(0);
    while (!atomic_compare_exchange_weak(&all, &me.next, &me)) {}
    /* The kernel comes by once a second. If it does not, it waits for a lock that we hold. */
    for (int i = 0; i < 500 && !me.is_heard; i++) usleep(10000);
    while (me.is_heard) pause();
  }
  cy_leave(code);
}
