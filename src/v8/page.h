/* A page: an isolate of V8 with one context, and the stack its scripts run on. */
#pragma once
#include "attic.h"
#include "fiber.h"
#include "v8.h"

/* A value as Blood has it, see `Value` in src/js/value.blood. Strings and objects stay with V8; Blood
 * gets the number of their place in a table. */
enum { UNDEFINED, NULL_, BOOL, NUMBER, STRING, SYMBOL, OBJECT, BIG, NODE, SURFACE };
typedef struct { uint32_t tag; union { uint8_t is; double number; uint32_t id; }; } Value;

/* What a script has done when Blood is back. */
enum { DONE, THREW, NATIVE, WAITS };
typedef struct { uint32_t native, count; Value value; } Note;

/* What Blood wants of a script. */
enum { CALL, LOAD, TO_TEXT, TO_NUMBER, JOBS, GET, ASIDE, ANSWER };
typedef struct {
  int kind, count;
  const Value *f, *self, *args;
  const char *text, *name; size_t len, name_len;
  bool threw;
} Command;

typedef struct { const X **at; uint32_t len, room; } List;

/* A module, and the numbers of those that its requests stand for. */
typedef struct { const X *module, *value; uint32_t *needs; int count; } Module;

/* A memory of WebAssembly, see buffers.c. */
typedef struct Memory { struct Memory *next; double id; char *at; bool is_there; Stored stored; } Memory;
typedef struct Store Store;

/* Of a file with code: what its head comes to, and the text. */
typedef struct { uint64_t head, text; } Name;
/* What is known about the code of a script, see code.c: a copy of it if there was one, for V8 to read. */
typedef struct { uint8_t *at; size_t len; X *cached; Name name; bool is_module, is_wanted; } Code;
/* A script whose code will be written down in a moment. */
typedef struct { const X *script, *text; Name name; uint64_t since; bool is_module; } Waiting;
#define OWNER 288

typedef struct Page {
  X *isolate, *buffers;
  const X *context, *template, *envelope; /* what nodes are made of, and what is sealed, see value.c */
  const X *aside; /* the world that is not in use, see `cyv8_step_aside` */
  uint64_t scope[8]; /* where values live that Blood holds between two tasks */
  List locals, globals, things[2]; /* nodes and surfaces, by their numbers */
  uint32_t *spare; uint32_t spare_len, spare_room; /* free places in `globals` */
  uint32_t *dead; uint32_t dead_len, dead_room; /* surfaces nobody needs any more */
  List unhandled; /* promises that failed with nobody listening */
  Module *modules; uint32_t modules_len, modules_room;
  Fiber fiber;
  int what, depth;
  Command command;
  Note note;
  const Value *args;
  const X *import_, *meta; /* hooks of the prelude for modules */
  /* See watch.c. `is_stopped` is 1 for a script that took too long, 2 if the page is to run nothing more. */
  struct Page *next; uint64_t until, limit_ms, *leash, leash_name;
  volatile int is_stopped; int is_full, was_stopped;
  int64_t weight; /* see `weigh` */
  uint64_t runs; /* how often scripts have begun */
  Store *store; Memory *memories;
  bool is_copy; X *model; /* see image.c */
  X *profiler; char *profile;
  /* For whom code is kept, and where, see code.c. */
  char owner[OWNER]; uint64_t context_number; bool is_named;
  Waiting *waiting; uint32_t waiting_len;
  void *video[4];
} Page;
void release_video(Page *p, unsigned index);

/* An id with this bit is of `globals`, and stays good until it is dropped. */
#define KEPT 0x80000000u

Page *page_in(uint64_t page); /* the page, with its isolate entered */
Page *page_of(X *isolate);
uint32_t list_add(List *l, const X *v);
Value value_of(Page *p, const X *v);
const X *local_of(Page *p, const Value *v);
const X *text_of(Page *p, const char *text, size_t len);
const X *load_script(Page *p, const X *text, const X *name);
void answer(const X *info, const X *v);
/* Goes back to Blood with `p->what`, and does what it asks for until it has an answer. */
bool ask_blood(Page *p, const X **out);
void install_host(Page *p, const X *host);
void forget_modules(Page *p);
void listen_for_modules(Page *p);
void put(Page *p, const X *object, const char *name, const X *v);
void fail_with(X *isolate, const char *text);
X *new_buffers(Store **store);
void forget_memories(Page *p);
void on_native(const X *info);
void on_own(const X *info);
void on_caller(const X *info);
void mark_thing(const X *object, uintptr_t word);
/* An object that scripts can hold but not open: `what`, a buffer or a text, and a note about it. */
const X *seal(Page *p, const X *what, const X *note);
bool is_sealed(const X *v);
X *open_model(Page *p, uint64_t *params);
const X *text_in_file(Page *p, const X *text);
extern char files_folder[1024]; /* where all files go */
void code_find(Page *p, Code *c, const X *text, bool is_module);
void code_used(Page *p, Code *c, const X *text, const X *made);
void code_write(Page *p, bool is_closing);
uint64_t sum_of(const void *bytes, size_t len, uint64_t sum);
uint64_t program_sum(void); /* of the image that this program brings along */
const X *shared_text(Page *p, const char *text, size_t len);
bool use_image(uint64_t *params);
void begin_page(bool is_model);
void end_begin(void);
void read_image(Page *p);
void find_image(void);
const X *new_context(Page *p, const X *global); /* one without the prelude */
void close_contents(Page *p);
void close_rest(Page *p);
void end_profiler(Page *p);
void snapshot_stack(Page *p, bool active);
void weigh(Page *p, int64_t bytes);
void watch_begin(Page *p);
void watch_rest(Page *p);
void watch_go_on(Page *p);
void watch_end(Page *p);
uint64_t cyv8_time(void);
