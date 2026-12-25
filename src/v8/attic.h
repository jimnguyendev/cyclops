/* Memory that lies in a file while nobody looks at it, see attic.c. */
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct { int file; size_t size; bool is_mapped; } Stored; /* all zero at first */

/* Whole pages only. Answers how many bytes had to be written, or -1 if all stays as it was. */
int64_t attic_store(Stored *s, char *at, size_t size, const char *folder);
/* The memory is gone, or somebody else's. */
void attic_forget(Stored *s);
