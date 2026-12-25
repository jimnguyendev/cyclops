/* A fence of the operating system around the whole program.
 *
 * A page is somebody else's program. If it finds a hole in V8 or in the C code around it, it can do
 * what this process may do. So before the first page is loaded the process gives up what it does not
 * need: it writes only into the folders it was given, starts no other program, talks to no other
 * program on this machine through a socket file, and, if it is told so, does not read what belongs to
 * the user. There is no way back, not even for ourselves.
 *
 * macOS has Seatbelt for this, a list of rules as text. Linux has two things: Landlock is about files,
 * and seccomp is about calls into the kernel. The network stays open, because a browser needs it.
 *
 * All of it has to be done while there is one thread: on Linux only threads that come later inherit
 * what Landlock says. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

enum { FILES = 1, PROGRAMS = 2 }; /* what is kept in, the answer of `cyv8_fence` */

#define MOST 16
static struct { char path[PATH_MAX]; bool is_written; } gates[MOST];
static int count;

/* Remembers a file or a folder with all that is in it, to be read, or to be written as well. Answers
 * whether it is there. */
bool cyv8_gate(const char *name, size_t len, bool is_written) {
  char path[PATH_MAX];
  if (count == MOST || len >= sizeof path) return false;
  memcpy(path, name, len); path[len] = 0;
  /* The rules are about real places: /tmp is a link on macOS. */
  if (!realpath(path, gates[count].path)) return false;
  gates[count++].is_written = is_written;
  return true;
}

/* A folder of our own for files without a name: everybody writes into /tmp, and we should not. It is
 * the same one every time, so that nothing is left over when the process is killed. Answers the length
 * of its path, or 0 if somebody else has made it. */
size_t cyv8_own_folder(char *out, size_t len) {
  struct stat s; char path[64];
  int n = snprintf(path, sizeof path, "/tmp/cyclops-%u", (unsigned)getuid());
  if ((size_t)n > len) return 0;
  mkdir(path, 0700);
  if (lstat(path, &s) || !S_ISDIR(s.st_mode) || s.st_uid != getuid() || (s.st_mode & 077)) return 0;
  memcpy(out, path, (size_t)n);
  return (size_t)n;
}

#ifdef __APPLE__
#include <mach-o/dyld.h>

int sandbox_init(const char *rules, uint64_t flags, char **error); /* old, and still what everybody uses */

static char rules[MOST * PATH_MAX * 2 + 8192];
static size_t used;
static void rule(const char *text) { used += (size_t)snprintf(rules + used, sizeof rules - used, "%s", text); }

/* A rule about one place and what lies in it. */
static void rule_at(const char *verb, const char *path) {
  rule(verb); rule(" (subpath \"");
  for (; *path; path++) { char one[3] = { *path, 0, 0 }; if (*path == '"' || *path == '\\') { one[0] = '\\'; one[1] = *path; } rule(one); }
  rule("\"))\n");
}

/* The last rule that fits is the one that counts, but one for `file-read-data` always goes before one
 * for `file-read*`. */
static const char *const ALWAYS =
  "(version 1)\n(allow default)\n"
  "(deny file-write*)\n(allow file-write* (literal \"/dev/null\"))\n"
  "(deny process-exec*)\n(deny process-fork)\n"
  /* Asking somebody else to start a program, or typing into the terminal, comes to the same. */
  "(deny lsopen)\n(deny appleevent-send)\n(deny job-creation)\n(deny file-ioctl (regex #\"^/dev/tty\"))\n"
  "(deny signal (target others))\n(deny process-info* (target others))\n(deny mach-priv-task-port)\n"
  /* Of the services of the system: names of hosts, and which certificates are trusted. */
  "(deny mach-lookup)\n(allow mach-lookup (global-name-regex #\"^com\\.apple\\.(trustd|SecurityServer|securityd|dnssd|system\\.(opendirectoryd|notification_center|logger|DirectoryService)|SystemConfiguration|networkd|nehelper|diagnosticd|logd|cfprefsd)\"))\n"
  "(deny network-outbound (remote unix-socket))\n(allow network-outbound (literal \"/private/var/run/mDNSResponder\"))\n";

uint32_t cyv8_fence(bool may_read) {
  rule(ALWAYS);
  if (!may_read) {
    const char *home = getenv("HOME"); char real[PATH_MAX];
    rule_at("(deny file-read-data", "/Users"); rule_at("(deny file-read-data", "/Volumes");
    rule_at("(deny file-read-data", "/private/tmp"); rule_at("(deny file-read-data", "/private/var/folders");
    if (home && realpath(home, real) && strcmp(real, "/")) rule_at("(deny file-read-data", real);
    /* The program itself, for the places in a report of a crash. */
    char self[PATH_MAX]; uint32_t size = sizeof self;
    if (!_NSGetExecutablePath(self, &size) && realpath(self, real)) rule_at("(allow file-read-data", real);
  }
  for (int i = 0; i < count; i++)
    rule_at(gates[i].is_written ? "(allow file-read-data file-read* file-write*" : "(allow file-read-data file-read*", gates[i].path);
  char *error = 0;
  return used < sizeof rules && !sandbox_init(rules, 0, &error) ? FILES | PROGRAMS : 0;
}

#else
#include <dirent.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/syscall.h>

/* Landlock, as in <linux/landlock.h>, which is not on every machine that builds this. */
enum {
  RUN = 1 << 0, WRITE = 1 << 1, READ = 1 << 2, LIST = 1 << 3, CHANGE = 0x1ff0, /* make and remove, of every kind */
  MOVE = 1 << 13, CUT = 1 << 14, DEVICE = 1 << 15,
};
struct ruleset { uint64_t files, net, scoped; };
struct place { uint64_t allowed; int32_t folder; } __attribute__((packed));
#define NEW_RULESET 444
#define ADD_RULE 445
#define RESTRICT_SELF 446

/* `allowed` for a file or a folder. What only makes sense for a folder is an error for a file. */
static bool allow(int set, const char *path, uint64_t allowed) {
  int at = open(path, O_PATH | O_CLOEXEC);
  if (at < 0) return errno == ENOENT;
  struct stat s;
  if (!fstat(at, &s) && !S_ISDIR(s.st_mode)) allowed &= RUN | WRITE | READ | CUT | DEVICE;
  struct place place = { allowed, at };
  bool ok = !allowed || !syscall(ADD_RULE, set, 1, &place, 0);
  close(at);
  return ok;
}

static bool fence_files(bool may_read) {
  long version = syscall(NEW_RULESET, 0, 0, 1);
  if (version < 1) return false;
  int threads = 0; DIR *tasks = opendir("/proc/self/task");
  if (tasks) { for (struct dirent *d; (d = readdir(tasks));) threads += d->d_name[0] != '.'; closedir(tasks); }
  if (threads > 1) return false;

  uint64_t change = WRITE | CHANGE | (version >= 2 ? MOVE : 0) | (version >= 3 ? CUT : 0), read = READ | LIST;
  /* From version 6 on: no signals and no nameless sockets to those outside. */
  struct ruleset all = { RUN | change | (may_read ? 0 : read), 0, version >= 6 ? 3 : 0 };
  int set = (int)syscall(NEW_RULESET, &all, version >= 6 ? sizeof all : sizeof all.files, 0);
  if (set < 0) return false;
  bool ok = allow(set, "/dev/null", (WRITE | (may_read ? 0 : READ)) & all.files);
  if (!may_read) {
    static const char *const SYSTEM[] = { "/usr", "/lib", "/lib64", "/etc", "/proc", "/sys/devices/system/cpu", "/sys/fs/cgroup", "/dev/urandom", "/dev/random",
      "/run/systemd/resolve", "/run/resolvconf", "/run/NetworkManager", "/var/lib/ca-certificates", "/nix/store", "/proc/self/exe" };
    for (size_t i = 0; i < sizeof SYSTEM / sizeof *SYSTEM; i++) ok &= allow(set, SYSTEM[i], read);
  }
  for (int i = 0; i < count; i++) ok &= allow(set, gates[i].path, (read | (gates[i].is_written ? change : 0)) & all.files);
  ok = ok && !syscall(RESTRICT_SELF, set, 0);
  close(set);
  return ok;
}

/* Calls that a browser never makes. The first starts programs; the others look into other programs,
 * change what is mounted or run code in the kernel, and most break-outs begin with one of them. */
static const int NEVER[] = {
  SYS_execve, SYS_execveat, SYS_ptrace, SYS_process_vm_readv, SYS_process_vm_writev, SYS_mount, SYS_umount2, SYS_pivot_root, SYS_chroot, SYS_unshare, SYS_setns,
  SYS_bpf, SYS_perf_event_open, SYS_init_module, SYS_finit_module, SYS_delete_module, SYS_kexec_load, SYS_keyctl, SYS_add_key, SYS_request_key, SYS_userfaultfd,
  SYS_open_by_handle_at, SYS_name_to_handle_at, SYS_reboot, SYS_swapon, SYS_swapoff, SYS_acct,
  428 /* open_tree */, 429 /* move_mount */, 430 /* fsopen */, 431 /* fsconfig */, 432 /* fsmount */, 433 /* fspick */, 438 /* pidfd_getfd */, 442 /* mount_setattr */,
};
/* These look as if the kernel were older: whoever asks has another way. A filter cannot see what
 * `clone3` is asked for. */
static const int UNKNOWN[] = { 425 /* io_uring_setup */, 426 /* io_uring_enter */, 427 /* io_uring_register */, 435 /* clone3 */ };

#ifdef __x86_64__
#define MACHINE AUDIT_ARCH_X86_64
#else
#define MACHINE AUDIT_ARCH_AARCH64
#endif
#define IS(value, yes, no) (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, value, yes, no)
#define LOAD(what) (struct sock_filter)BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, what))
#define ANSWER(what) (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, what)
#define FAIL(error) ANSWER(SECCOMP_RET_ERRNO | (error))

static bool fence_calls(void) {
  struct sock_filter f[160]; unsigned short n = 0;
  f[n++] = LOAD(arch); f[n++] = IS(MACHINE, 1, 0); f[n++] = ANSWER(SECCOMP_RET_KILL_PROCESS);
  f[n++] = LOAD(nr);
#ifdef __x86_64__
  /* The same calls again under other numbers, for programs with short pointers. */
  f[n++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, 0, 1); f[n++] = FAIL(ENOSYS);
#endif
  for (size_t i = 0; i < sizeof NEVER / sizeof *NEVER; i++) { f[n++] = IS((uint32_t)NEVER[i], 0, 1); f[n++] = FAIL(EPERM); }
  for (size_t i = 0; i < sizeof UNKNOWN / sizeof *UNKNOWN; i++) { f[n++] = IS((uint32_t)UNKNOWN[i], 0, 1); f[n++] = FAIL(ENOSYS); }
  /* No socket files: behind one may be a program that starts others, like Docker's. */
  f[n++] = IS(SYS_socket, 0, 6); f[n++] = LOAD(args[0]);
  f[n++] = IS(AF_INET, 3, 0); f[n++] = IS(AF_INET6, 2, 0); f[n++] = IS(AF_NETLINK, 1, 0);
  f[n++] = FAIL(EAFNOSUPPORT); f[n++] = ANSWER(SECCOMP_RET_ALLOW);
  /* No typing into the terminal: TIOCSTI and TIOCLINUX. */
  f[n++] = IS(SYS_ioctl, 0, 5); f[n++] = LOAD(args[1]);
  f[n++] = IS(0x5412, 2, 0); f[n++] = IS(0x541c, 1, 0);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW); f[n++] = FAIL(EPERM);
  /* Threads, but no new world in which one is root: CLONE_NEWUSER. */
  f[n++] = IS(SYS_clone, 0, 4); f[n++] = LOAD(args[0]);
  f[n++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, 0x10000000, 0, 1);
  f[n++] = FAIL(EPERM); f[n++] = ANSWER(SECCOMP_RET_ALLOW);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW);
  struct sock_fprog all = { n, f };
  return !syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_TSYNC, &all);
}

uint32_t cyv8_fence(bool may_read) {
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return 0;
  uint32_t kept = fence_files(may_read) ? FILES : 0; /* first: the filter would not mind, but the order is plain */
  return kept | (fence_calls() ? PROGRAMS : 0);
}
#endif

/* For the tests: does what a page must not be able to do, and answers whether it could. `r` reads a
 * file or a folder, `w` writes a file, `x` starts a program, `u` talks to a socket file. */
bool cyv8_try(uint8_t what, const char *name, size_t len) {
  char path[PATH_MAX];
  if (len >= sizeof path) return false;
  memcpy(path, name, len); path[len] = 0;
  if (what == 'r' || what == 'w') {
    int file = open(path, what == 'r' ? O_RDONLY | O_CLOEXEC : O_WRONLY | O_CREAT | O_CLOEXEC, 0600);
    if (file >= 0) close(file);
    return file >= 0;
  }
  if (what == 'x') {
    pid_t child = fork(); int how = 1;
    if (child < 0) return false;
    if (!child) { execl(path, path, (char *)0); _exit(127); }
    return waitpid(child, &how, 0) == child && WIFEXITED(how) && WEXITSTATUS(how) != 127;
  }
  struct sockaddr_un to = { .sun_family = AF_UNIX };
  int line = socket(AF_UNIX, SOCK_STREAM, 0);
  if (line < 0 || len >= sizeof to.sun_path) return false;
  memcpy(to.sun_path, path, len + 1);
  bool ok = !connect(line, (struct sockaddr *)&to, sizeof to);
  close(line);
  return ok;
}
