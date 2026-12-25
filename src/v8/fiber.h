/* A second stack in the same thread.
 *
 * V8 calls back into the browser in the middle of a script. Blood has no way to find its own state
 * again from inside a C callback, and it should not have one. So a script runs on a stack of its
 * own: when it needs something from the browser, the thread goes back to the stack of Blood as if
 * the call to V8 had returned, and says what is wanted. Later the script goes on where it was. */
#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct { void *here; void *there; char *memory; size_t size; } Fiber;

/* `body` never returns: it hands over with `fiber_leave` whenever it has nothing to do. */
int fiber_open(Fiber *f, size_t size, void (*body)(void *), void *about);
void fiber_close(Fiber *f);
/* From Blood to the fiber, until it leaves. */
void fiber_go(Fiber *f);
/* From the fiber back to Blood. */
void fiber_leave(Fiber *f);
/* The lowest address that a script may use. */
char *fiber_floor(Fiber *f);
/* Where the stack that the caller runs on began, if that is the fiber, else 0. */
char *fiber_end(Fiber *f);
