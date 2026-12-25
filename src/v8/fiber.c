/* See fiber.h. What a function may expect to find unchanged after a call is saved on the old stack,
 * and the same is taken from the new one. That is all there is to it. */
#include "fiber.h"
#include <sys/mman.h>
#include <unistd.h>

void cyv8_switch(void **from, void *to);
void cyv8_begin(void);

#if defined(__APPLE__)
#define NAME(x) "_" #x
#else
#define NAME(x) #x
#endif

#if defined(__aarch64__)
#define SAVED 20 /* x19 to x30 and d8 to d15 */
__asm__(".text\n.p2align 2\n.globl " NAME(cyv8_switch) "\n" NAME(cyv8_switch) ":\n"
        "sub sp, sp, #160\n"
        "stp x19, x20, [sp]\n stp x21, x22, [sp, #16]\n stp x23, x24, [sp, #32]\n stp x25, x26, [sp, #48]\n"
        "stp x27, x28, [sp, #64]\n stp x29, x30, [sp, #80]\n stp d8, d9, [sp, #96]\n stp d10, d11, [sp, #112]\n"
        "stp d12, d13, [sp, #128]\n stp d14, d15, [sp, #144]\n"
        "mov x9, sp\n str x9, [x0]\n mov sp, x1\n"
        "ldp x19, x20, [sp]\n ldp x21, x22, [sp, #16]\n ldp x23, x24, [sp, #32]\n ldp x25, x26, [sp, #48]\n"
        "ldp x27, x28, [sp, #64]\n ldp x29, x30, [sp, #80]\n ldp d8, d9, [sp, #96]\n ldp d10, d11, [sp, #112]\n"
        "ldp d12, d13, [sp, #128]\n ldp d14, d15, [sp, #144]\n"
        "add sp, sp, #160\n br x30\n" /* not `ret`: the processor would bet on the wrong place to return to */
        ".globl " NAME(cyv8_begin) "\n" NAME(cyv8_begin) ":\n mov x0, x20\n mov x29, xzr\n mov x30, xzr\n blr x19\n brk #1\n");
static void prepare(void **top, void (*body)(void *), void *about) {
  top[0] = (void *)body; top[1] = about; top[11] = (void *)cyv8_begin; /* x19, x20, x30 */
}
#elif defined(__x86_64__)
#define SAVED 9 /* rbp, rbx, r12 to r15, where to go on, and two so that a call finds the stack at a multiple of 16 */
__asm__(".text\n.p2align 4\n.globl " NAME(cyv8_switch) "\n" NAME(cyv8_switch) ":\n"
        "pushq %rbp\n pushq %rbx\n pushq %r12\n pushq %r13\n pushq %r14\n pushq %r15\n"
        "movq %rsp, (%rdi)\n movq %rsi, %rsp\n"
        "popq %r15\n popq %r14\n popq %r13\n popq %r12\n popq %rbx\n popq %rbp\n popq %rcx\n jmp *%rcx\n" /* not `ret`: the processor would bet on the wrong place to return to */
        ".globl " NAME(cyv8_begin) "\n" NAME(cyv8_begin) ":\n movq %r12, %rdi\n xorl %ebp, %ebp\n callq *%rbx\n ud2\n");
static void prepare(void **top, void (*body)(void *), void *about) {
  top[3] = about; top[4] = (void *)body; top[6] = (void *)cyv8_begin; /* r12, rbx, return address */
}
#else
#error "no way to switch stacks on this processor yet"
#endif

int fiber_open(Fiber *f, size_t size, void (*body)(void *), void *about) {
  size_t page = (size_t)sysconf(_SC_PAGESIZE);
  f->size = size;
  f->memory = mmap(0, size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
  if (f->memory == MAP_FAILED) { f->memory = 0; return 0; }
  mprotect(f->memory, page, PROT_NONE); /* whoever goes too deep ends here, not in foreign memory */
  void **top = (void **)(f->memory + size) - SAVED;
  prepare(top, body, about);
  f->there = top;
  return 1;
}
void fiber_close(Fiber *f) { if (f->memory) munmap(f->memory, f->size); f->memory = 0; }
void fiber_go(Fiber *f) { cyv8_switch(&f->here, f->there); }
void fiber_leave(Fiber *f) { cyv8_switch(&f->there, f->here); }
/* Room for the C++ of V8 itself, which does not count what it uses. */
char *fiber_floor(Fiber *f) { return f->memory + 160 * 1024; }
char *fiber_end(Fiber *f) { char here; return &here >= f->memory && &here < f->memory + f->size ? f->memory + f->size : 0; }
