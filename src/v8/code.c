/* What V8 made of large scripts, for the next page that runs them.
 *
 * To read three megabytes of script and to compile what is called of it takes V8 150 ms, each time a
 * page of that site is opened. V8 can write down what it made (its "code cache") and begin from there.
 * So two seconds after such a script has run, or when its page closes, that is written into a file.
 * By then the file has the functions that a page needs to stand, and not the rest.
 *
 * V8 believes what is in there: whoever can write it can run machine code. So a page has no way to say
 * what goes in or for which script. A file begins with everything that has to be the same, the whole text
 * of the script too. It is compared letter by letter, so no number that two scripts could share decides.
 * The site that loaded the script is part of it, or else a page could find out by the time it takes what
 * other sites have loaded. And V8 looks for itself whether it is the same V8 with the same switches.
 *
 * With a profile the file has a name there, and is written the first time. Without one, and in the other
 * browser contexts, it has none, and only what is seen twice is kept: most pages are opened once. */
#include "page.h"
#include <dirent.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

typedef struct { const uint8_t *at; int len; bool is_refused; int policy; } Cached; /* v8::ScriptCompiler::CachedData */
Cached *v8__ScriptCompiler__CachedData__NEW(const uint8_t *, int);
void v8__ScriptCompiler__CachedData__DELETE(Cached *);
uint32_t v8__ScriptCompiler__CachedDataVersionTag(void);
Cached *v8__UnboundScript__CreateCodeCache(const X *);
Cached *v8__UnboundModuleScript__CreateCodeCache(const X *);
const X *v8__Script__GetUnboundScript(const X *);
const X *v8__Module__GetUnboundModuleScript(const X *);

#define LONG 100000 /* letters that are worth it */
#define AGE 2000000000u /* nanoseconds until a page stands */
#define MOST_WAIT 32 /* scripts of one page */
#define PIECE 65536

/* What a file begins with. Then come the text and the code. */
typedef struct { uint64_t mark, program, version, kind, text, code, sum; char owner[OWNER]; } Head;
#define MARK 0x3165646f63796331ull

/* Files that this process has made. `file` is -1 for one with a name. */
typedef struct Kept { struct Kept *next; Name name; uint64_t context; size_t size; int file; } Kept;
/* Without a name, and with one: how many bytes and how many files there may be. */
static struct { Kept *first; const size_t most, most_files; } kept[2] = { { 0, 128000000, 32 }, { 0, 128000000, 4096 } };
static Name seen[256]; static uint32_t seen_len;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

/* Any change of one word changes the sum. This is against damage and for names, not against anybody. */
uint64_t sum_of(const void *bytes, size_t len, uint64_t sum) {
  const char *at = bytes; uint64_t word;
  for (; len >= 8; at += 8, len -= 8) { memcpy(&word, at, 8); sum = (sum ^ word) * 0x9e3779b97f4a7c15ull; sum ^= sum >> 32; }
  word = 0; memcpy(&word, at, len); sum = (sum ^ word) * 0x9e3779b97f4a7c15ull;
  return sum ^ sum >> 32;
}
static bool is_same(Name a, Name b) { return a.head == b.head && a.text == b.text; }

static bool path_of(char *out, size_t room, Name name) { return (size_t)snprintf(out, room, "%s/%016llx%016llx.code", files_folder, (unsigned long long)name.head, (unsigned long long)name.text) < room; }

/* Lets go of a file. With the lock held. */
static void drop(Kept **at) {
  Kept *k = *at; char path[1100];
  *at = k->next;
  if (k->file >= 0) close(k->file); else if (path_of(path, sizeof path, k->name)) unlink(path);
  free(k);
}
static void forget(int named, Name name) {
  char path[1100];
  pthread_mutex_lock(&lock);
  for (Kept **at = &kept[named].first; *at;) if (is_same((*at)->name, name)) drop(at); else at = &(*at)->next;
  if (named && path_of(path, sizeof path, name)) unlink(path); /* it may be from an earlier run */
  pthread_mutex_unlock(&lock);
}
/* All that pages of a browser context have left, or with the highest number all there is. */
void cyv8_forget_codes(uint64_t context) {
  pthread_mutex_lock(&lock);
  for (int i = 0; i < 2; i++) for (Kept **at = &kept[i].first; *at;) if (context == UINT64_MAX || (*at)->context == context) drop(at); else at = &(*at)->next;
  pthread_mutex_unlock(&lock);
}
static void add(int named, Kept new) {
  size_t size = 0, count = 0; Kept *k = malloc(sizeof *k);
  if (!k) { if (new.file >= 0) close(new.file); return; }
  *k = new;
  pthread_mutex_lock(&lock);
  k->next = kept[named].first; kept[named].first = k;
  /* The newest are in front, and what is too much goes from the end. */
  for (Kept **at = &kept[named].first; *at;) {
    size += (*at)->size; count++;
    if (size > kept[named].most || count > kept[named].most_files) { size -= (*at)->size; drop(at); } else at = &(*at)->next;
  }
  pthread_mutex_unlock(&lock);
}
/* Whether there is such a file. One without a name is opened too, and comes to the front. */
static bool has(int named, Name name, int *file) {
  bool found = false;
  pthread_mutex_lock(&lock);
  for (Kept **at = &kept[named].first; *at; at = &(*at)->next) if (is_same((*at)->name, name)) {
    Kept *k = *at;
    *at = k->next; k->next = kept[named].first; kept[named].first = k;
    if (file && k->file >= 0) *file = fcntl(k->file, F_DUPFD_CLOEXEC, 0);
    found = true; break;
  }
  pthread_mutex_unlock(&lock);
  return found;
}
/* Whether a script was here before, and from now on it was. */
static bool was_seen(Name name) {
  bool found = false;
  pthread_mutex_lock(&lock);
  for (size_t i = 0; i < 256 && !found; i++) found = is_same(seen[i], name);
  if (!found) seen[seen_len++ % 256] = name;
  pthread_mutex_unlock(&lock);
  return found;
}

/* A file with a name must be ours alone, or somebody else could tell V8 what to run. */
static int open_named(Name name) {
  char path[1100]; struct stat s;
  int file = path_of(path, sizeof path, name) ? open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW) : -1;
  if (file >= 0 && (fstat(file, &s) || !S_ISREG(s.st_mode) || s.st_uid != geteuid() || (s.st_mode & 022))) { close(file); return -1; }
  return file;
}
static bool read_all(int file, void *out, size_t n, size_t from) {
  for (char *at = out; n;) {
    ssize_t got = pread(file, at, n, (off_t)from);
    if (got <= 0) return false;
    at += got; from += (size_t)got; n -= (size_t)got;
  }
  return true;
}
/* The code in a file, if it begins with `want` and the text. */
static uint8_t *read_code(int file, const Head *want, const char *text, size_t *len) {
  Head h; uint8_t *code = 0; char *piece = malloc(PIECE);
  bool ok = piece && read_all(file, &h, sizeof h, 0) && h.code > 0 && h.code <= INT32_MAX;
  if (ok) {
    Head same = *want; same.code = h.code; same.sum = h.sum;
    ok = !memcmp(&same, &h, sizeof h);
  }
  for (size_t at = 0; ok && at < want->text; at += PIECE) {
    size_t n = want->text - at < PIECE ? want->text - at : PIECE;
    ok = read_all(file, piece, n, sizeof h + at) && !memcmp(piece, text + at, n);
  }
  free(piece);
  if (!ok || !(code = malloc(h.code))) return 0;
  if (!read_all(file, code, h.code, sizeof h + h.text) || sum_of(code, h.code, h.code) != h.sum) { free(code); return 0; }
  *len = h.code;
  return code;
}

/* Fills in the head for a script, and answers where its letters are until the view is closed. */
static const char *open_text(Page *p, const X *text, bool is_module, Head *h, View *view) {
  v8__String__ValueView__CONSTRUCT(view, p->isolate, text);
  *h = (Head){ MARK, program_sum(), v8__ScriptCompiler__CachedDataVersionTag(), (uint64_t)is_module | (uint64_t)!view->is_one_byte << 1, (size_t)view->len << !view->is_one_byte, 0, 0, {0} };
  memcpy(h->owner, p->owner, sizeof h->owner);
  return view->at;
}
/* No other build can use what this one has written, and each writes a hundred megabytes for a large app.
 * So what others have left in the folder of a profile goes, before the first script is looked for. */
static void sweep(void) {
  DIR *folder = opendir(files_folder);
  if (!folder) return;
  for (struct dirent *one; (one = readdir(folder));) {
    char path[1400]; Head h = {0}; const char *end = strstr(one->d_name, ".code");
    if (!end || (size_t)snprintf(path, sizeof path, "%s/%s", files_folder, one->d_name) >= sizeof path) continue;
    int file = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
    if (file < 0) continue;
    bool is_ours = read_all(file, &h, sizeof h, 0) && h.mark == MARK && h.program == program_sum() && h.version == v8__ScriptCompiler__CachedDataVersionTag();
    close(file);
    if (!is_ours && !end[5]) unlink(path); /* one with more after its name is being written */
  }
  closedir(folder);
}
void code_find(Page *p, Code *c, const X *text, bool is_module) {
  *c = (Code){ .is_module = is_module };
  if (!p->owner[0] || p->model || v8__String__Length(text) < LONG) return;
  static pthread_once_t once = PTHREAD_ONCE_INIT;
  if (p->is_named) pthread_once(&once, sweep);
  Head h; View view; int file = -1;
  const char *at = open_text(p, text, is_module, &h, &view);
  c->name = (Name){ sum_of(&h, sizeof h, 0), sum_of(at, h.text, 0) };
  if (p->is_named) file = open_named(c->name); else has(0, c->name, &file);
  if (file >= 0) { c->at = read_code(file, &h, at, &c->len); close(file); }
  v8__String__ValueView__DESTRUCT(&view);
  if (!c->at && (file >= 0 || p->is_named)) forget(p->is_named, c->name); /* it is damaged, or somebody has taken it away */
  c->is_wanted = !c->at && (p->is_named || was_seen(c->name));
  if (c->at) c->cached = (X *)v8__ScriptCompiler__CachedData__NEW(c->at, (int)c->len);
}
/* After V8 has compiled it: `made` is a script or a module, or 0 if it is wrong. */
void code_used(Page *p, Code *c, const X *text, const X *made) {
  if (c->cached && ((Cached *)c->cached)->is_refused) { forget(p->is_named, c->name); c->is_wanted = true; }
  if (!c->is_wanted || !made || p->waiting_len == MOST_WAIT) return;
  if (!p->waiting && !(p->waiting = malloc(MOST_WAIT * sizeof *p->waiting))) return;
  const X *whole = c->is_module ? v8__Module__GetUnboundModuleScript(made) : v8__Script__GetUnboundScript(made);
  p->waiting[p->waiting_len++] = (Waiting){ v8__Global__New(p->isolate, whole), v8__Global__New(p->isolate, text), c->name, cyv8_time(), c->is_module };
}

static bool write_file(int file, const Head *h, const char *text, const Cached *code) { return attic_write(file, (const char *)h, sizeof *h, 0) && attic_write(file, text, h->text, sizeof *h) && attic_write(file, (const char *)code->at, h->code, sizeof *h + h->text); }
static void write_code(Page *p, const Waiting *w) {
  if (p->is_full || has(p->is_named, w->name, 0)) return; /* no room to work in, or another page was faster */
  uint64_t scope[8]; Head h; View view; char path[1100], new[1100];
  v8__HandleScope__CONSTRUCT(scope, p->isolate);
  const X *whole = v8__Local__New(p->isolate, w->script), *text = v8__Local__New(p->isolate, w->text);
  Cached *code = w->is_module ? v8__UnboundModuleScript__CreateCodeCache(whole) : v8__UnboundScript__CreateCodeCache(whole);
  if (code && code->len > 0) {
    const char *at = open_text(p, text, w->is_module, &h, &view);
    h.code = (uint64_t)code->len; h.sum = sum_of(code->at, h.code, h.code);
    Kept k = { .name = w->name, .context = p->context_number, .size = sizeof h + h.text + h.code, .file = -1 };
    if (!p->is_named) {
      if ((k.file = attic_file(files_folder)) >= 0) { if (write_file(k.file, &h, at, code)) { attic_flush(k.file); add(0, k); } else close(k.file); }
    } else if (path_of(path, sizeof path, w->name) && snprintf(new, sizeof new, "%s.%llx", path, (unsigned long long)(uintptr_t)p) < (int)sizeof new) {
      int file = open(new, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC | O_NOFOLLOW, 0600);
      if (file >= 0) {
        bool ok = write_file(file, &h, at, code);
        /* A file that is not whole must never have the name. What a crash of the machine leaves is found by the sum. */
        if (close(file) || !ok || rename(new, path)) unlink(new); else add(1, k);
      }
    }
    v8__String__ValueView__DESTRUCT(&view);
  }
  if (code) v8__ScriptCompiler__CachedData__DELETE(code);
  v8__HandleScope__DESTRUCT(scope);
}
/* Writes down the first script that has waited long enough, or all if the page is about to close. */
void code_write(Page *p, bool is_closing) {
  while (p->waiting_len && (is_closing || cyv8_time() - p->waiting[0].since > AGE)) {
    Waiting w = p->waiting[0];
    memmove(p->waiting, p->waiting + 1, --p->waiting_len * sizeof *p->waiting);
    write_code(p, &w);
    v8__Global__Reset(w.script); v8__Global__Reset(w.text);
    if (!is_closing) break;
  }
  if (!p->waiting_len) { free(p->waiting); p->waiting = 0; }
}
void cyv8_write_code(uint64_t page) { if (((Page *)page)->waiting_len) code_write(page_in(page), false); }

/* From now on the page keeps code, for pages of the same owner. `is_named` says that there is a profile
 * for it. Without an owner nothing is kept. */
void cyv8_keep_code(uint64_t page, const char *owner, size_t len, uint64_t context, bool is_named) {
  Page *p = (Page *)page;
  memset(p->owner, 0, sizeof p->owner);
  if (len >= sizeof p->owner) return;
  memcpy(p->owner, owner, len);
  p->context_number = context; p->is_named = is_named;
}
