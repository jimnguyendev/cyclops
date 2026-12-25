/* Texts of scripts, in files.
 *
 * V8 keeps the text of every script, because it compiles a function only when it is called, and must
 * be able to say what the function looks like. So a page that loads 20 MB of script holds 20 MB of text
 * that is hardly ever read again, twice that if there is one letter in it that is not Latin, and as much
 * once more for each worker that runs the same.
 *
 * V8 also takes texts that lie outside its heap. So a long text is written into a file without a name,
 * and V8 gets the place where the file is mapped. The system drops those pages when it needs the memory,
 * and reads them again when somebody looks. Pages that run the same script share one. */
#include "page.h"
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

#define LONG 100000 /* bytes that are worth a file */

typedef struct Text { struct Text *next; char *at; size_t size; bool is_wide; int users; } Text;
static Text *texts;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static char folder[1024];

/* Where the files go. */
void cyv8_files(const char *name, size_t len) {
  if (len >= sizeof folder) return;
  pthread_mutex_lock(&lock); memcpy(folder, name, len); folder[len] = 0; pthread_mutex_unlock(&lock);
}

/* Answers where a text like the one at `at` is mapped, or 0 if there is no file to be had. */
static char *borrow(const char *at, size_t size, bool is_wide) {
  char *out = 0;
  pthread_mutex_lock(&lock);
  Text *t = texts;
  while (t && !(t->size == size && t->is_wide == is_wide && !memcmp(t->at, at, size))) t = t->next;
  if (t) { t->users++; out = t->at; }
  else if ((out = attic_text(at, size, folder)) && (t = malloc(sizeof *t))) { *t = (Text){ texts, out, size, is_wide, 1 }; texts = t; }
  pthread_mutex_unlock(&lock);
  return out;
}
static void give_back(const void *at) {
  pthread_mutex_lock(&lock);
  for (Text **t = &texts, *old; (old = *t); t = &old->next) if (old->at == at) {
    if (!--old->users) { munmap(old->at, old->size); *t = old->next; free(old); }
    break;
  }
  pthread_mutex_unlock(&lock);
}
static void drop(char *at, size_t len) { give_back(at); }
static void drop_wide(uint16_t *at, size_t len) { give_back(at); }

/* The same text, outside of V8's heap if it is long. */
const X *text_in_file(Page *p, const X *text) {
  size_t len = (size_t)v8__String__Length(text);
  /* What is written down in an image must be in it, see image.c. */
  if (len < LONG || p->model || v8__String__IsExternal(text)) return text;
  bool is_wide = !v8__String__ContainsOnlyOneByte(text);
  size_t size = is_wide ? len * 2 : len;
  char *copy = malloc(size), *at;
  if (!copy) return text;
  if (is_wide) v8__String__Write_v2(text, p->isolate, 0, (uint32_t)len, (uint16_t *)copy, 0);
  else v8__String__WriteOneByte_v2(text, p->isolate, 0, (uint32_t)len, (uint8_t *)copy, 0);
  at = borrow(copy, size, is_wide);
  free(copy);
  if (!at) return text;
  const X *out = is_wide ? v8__String__NewExternalTwoByte(p->isolate, (uint16_t *)at, len, drop_wide) : v8__String__NewExternalOneByte(p->isolate, at, len, drop);
  return out ? out : text;
}
