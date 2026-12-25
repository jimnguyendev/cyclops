/* Memory that lies in a file while nobody looks at it, see attic.c. */
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct { int file; size_t size; bool is_mapped; } Stored; /* all zero at first */

/* Whole pages only. Answers how many bytes had to be written, or -1 if all stays as it was. */
int64_t attic_store(Stored *s, char *at, size_t size, const char *folder);
/* Writes `size` bytes into a new file, and answers where it is mapped, only for reading, or 0. */
char *attic_text(const char *text, size_t size, const char *folder);
/* What these are made of: a file without a name or -1, writing `n` bytes at `to`, and seeing to it that
 * what was written does not stay in memory. */
int attic_file(const char *folder);
bool attic_write(int file, const char *at, size_t n, size_t to);
void attic_flush(int file);
/* How many bytes would have to be written again. */
size_t attic_owed(const Stored *s, char *at);
/* The memory is gone, or somebody else's. */
void attic_forget(Stored *s);
