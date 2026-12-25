/* A fence of the operating system around the whole program.
 *
 * A page is somebody else's program. If it finds a hole in V8 or in the C code around it, it can do
 * what this process may do. So before the first page is loaded the process gives up what it does not
 * need: it writes only into the folders it was given, starts no other program, talks to no other
 * program on this machine through a socket file, and does not read what programs keep about the user,
 * or, if it is told so, anything that belongs to the user. There is no way back, not even for ourselves.
 *
 * macOS has Seatbelt for this, a list of rules as text. Linux has two things: Landlock is about files,
 * and seccomp is about calls into the kernel. The network stays open, because a browser needs it.
 *
 * On Linux all of it has to be done while there is one thread: only threads that come later inherit
 * what Landlock says. On macOS it takes time to read the rules, but the last step holds for every
 * thread. So there are two calls, `cyv8_fence` and once V8 has started `cyv8_fence_up`. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <pwd.h>
#include <dirent.h>
#include <signal.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ipc.h>
#include <sys/mman.h>
#include <sys/shm.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

enum { FILES = 1, PROGRAMS = 2 }; /* what is kept in, the answer of `cyv8_fence_up` */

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

/* With `--files` the folders named there are all that a page or a client may name. The fence alone lets
 * more through, since the system wants to read its own files, and `--no-sandbox` has no fence. */
static bool only_gates;
void cyv8_only_gates(void) { only_gates = true; }
bool cyv8_may_open(const char *name, size_t len) {
  char path[PATH_MAX], real[PATH_MAX];
  if (!only_gates) return true;
  if (len >= sizeof path) return false;
  memcpy(path, name, len); path[len] = 0;
  if (!realpath(path, real)) return false;
  for (int i = 0; i < count; i++) {
    size_t n = strlen(gates[i].path);
    if (!gates[i].is_written && !strncmp(real, gates[i].path, n) && (!real[n] || real[n] == '/' || gates[i].path[n - 1] == '/')) return true;
  }
  return false;
}

/* Homes, where keys and tokens lie in files whose names begin with a dot. The user's own may be in two
 * places: `HOME` says one thing in a service or under `sudo`, and the list of users another. */
#ifdef __APPLE__
#define MOST_HOMES 16
#define ALL_HOMES "/Users"
#else
#define MOST_HOMES 256
#define ALL_HOMES "/home"
#endif
static char homes[MOST_HOMES][PATH_MAX];
static int home_count;

static void add_home(const char *name) {
  if (!name || !*name || home_count == MOST_HOMES || !realpath(name, homes[home_count])) return;
  for (int i = 0; i < home_count; i++) if (!strcmp(homes[i], homes[home_count])) return;
  home_count++;
}
static void find_homes(void) {
  if (home_count) return;
  add_home(getenv("HOME"));
  struct passwd *me = getpwuid(getuid());
  if (me) add_home(me->pw_dir);
  /* Those of others are closed to us, unless we are root. */
  if (getuid()) return;
  add_home("/root");
  DIR *all = opendir(ALL_HOMES);
  if (!all) return;
  for (struct dirent *d; (d = readdir(all));) {
    char path[PATH_MAX];
    if (d->d_name[0] != '.' && snprintf(path, sizeof path, ALL_HOMES "/%s", d->d_name) < (int)sizeof path) add_home(path);
  }
  closedir(all);
}

/* Whether `place` lies in `folder`, or is it. */
static bool lies_in(const char *place, const char *folder) {
  size_t n = strlen(folder);
  if (n == 1) return true;
  return !strncmp(place, folder, n) && (!place[n] || place[n] == '/');
}

/* Whether a home is `path` or lies in it. */
static bool has_home(const char *path) {
  for (int i = 0; i < home_count; i++) if (lies_in(homes[i], path)) return true;
  return false;
}

/* Remembers what somebody at the keyboard has named without calling it a gate: the folder we were
 * started in, or a page that is a file, with what lies beside it. But never the whole home. */
void cyv8_gate_near(const char *name, size_t len) {
  struct stat s;
  if (count == MOST || !cyv8_gate(name, len, false)) return;
  char *path = gates[count - 1].path, *slash = strrchr(path, '/');
  find_homes();
  if (!stat(path, &s) && S_ISDIR(s.st_mode)) { if (has_home(path)) count--; return; }
  if (slash == path) return;
  *slash = 0;
  if (has_home(path)) *slash = '/';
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

/* What `sandbox_init` consists of. Reading the rules takes 6 ms, however few there are, and a page is
 * there after 14. So a thread reads them while V8 starts, and what is left is to put them into force. */
int sandbox_init(const char *rules, uint64_t flags, char **error); /* old, and still what everybody uses */
typedef void *Read(const char *rules, void *names, char **error);
typedef int Apply(void *);

static char rules[(MOST * 2 + MOST_HOMES * 8) * PATH_MAX + 8192];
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
  /* A service that writes settings for whoever asks, memory that programs share, and drivers. */
  "(deny user-preference-write)\n(deny ipc-sysv*)\n(deny ipc-posix-shm-write*)\n(deny iokit-open*)\n"
  "(deny signal)\n(allow signal (target self))\n(deny process-info* (target others))\n(deny mach-priv-task-port)\n"
  /* Of the services of the system only what finds the names of hosts. Whom to trust is asked outside,
   * see src/net/trust.c: the service for that also knows the passwords. */
  "(deny mach-lookup)\n(allow mach-lookup (global-name-regex #\"^com\\.apple\\.(dnssd|system\\.(notification_center|logger)|SystemConfiguration|networkd|nehelper|diagnosticd|logd)\"))\n"
  "(deny network-outbound (remote unix-socket))\n(allow network-outbound (literal \"/private/var/run/mDNSResponder\"))\n";

static bool may_read;
static pthread_t reader;
static bool has_reader;
static void *ready;
static Apply *apply;

static void *read_rules(void *unused) {
  char home[PATH_MAX], real[PATH_MAX];
  (void)unused; rule(ALWAYS); find_homes();
  for (int h = 0; may_read && h < home_count; h++) {
    strcpy(home, homes[h]);
    if (!home[1]) continue;
    /* Names in the home that begin with a dot. The rule counts how deep the home lies, so that its
     * name need not be written as a pattern. */
    rule_at("(deny file-read-data (require-all", home); used -= 2; rule(" (regex #\"^");
    for (const char *c = home; *c; c++) if (*c == '/') rule("/[^/]+");
    rule("/\\.\")))\n");
    /* And what programs keep about the user, but for fonts and disks in the cloud. */
    static const char *const OPEN[] = { "Fonts", "CloudStorage", "Mobile Documents" };
    size_t end = strlen(home);
    if (end + 40 < sizeof home) {
      strcpy(home + end, "/Library"); rule_at("(deny file-read-data", home);
      for (size_t i = 0; i < sizeof OPEN / sizeof *OPEN; i++) { snprintf(home + end, sizeof home - end, "/Library/%s", OPEN[i]); rule_at("(allow file-read-data", home); }
    }
  }
  if (!may_read) {
    /* What every Mac has, and nobody's own things. */
    static const char *const SYSTEM[] = { "/System", "/usr/lib", "/usr/share", "/Library/Fonts", "/Library/Apple", "/Library/Preferences", "/private/etc", "/private/var/db/timezone", "/private/var/db/dyld", "/private/var/run/resolv.conf", "/dev" };
    rule_at("(deny file-read-data", "/"); rule("(allow file-read-data (literal \"/\"))\n");
    for (size_t i = 0; i < sizeof SYSTEM / sizeof *SYSTEM; i++) rule_at("(allow file-read-data", SYSTEM[i]);
  }
  /* The program itself, for the places in a report of a crash. */
  char self[PATH_MAX]; uint32_t size = sizeof self;
  if (!_NSGetExecutablePath(self, &size) && realpath(self, real)) rule_at("(allow file-read-data", real);
  for (int i = 0; i < count; i++)
    rule_at(gates[i].is_written ? "(allow file-read-data file-read* file-write*" : "(allow file-read-data file-read*", gates[i].path);
  char *error = 0;
  void *all = dlopen("/usr/lib/libsandbox.1.dylib", RTLD_LAZY);
  Read *compile = all ? (Read *)dlsym(all, "sandbox_compile_string") : 0;
  apply = all ? (Apply *)dlsym(all, "sandbox_apply") : 0;
  if (used < sizeof rules && compile && apply) ready = compile(rules, 0, &error);
  return 0;
}

void cyv8_fence(bool may) { may_read = may; has_reader = !pthread_create(&reader, 0, read_rules, 0); }
uint32_t cyv8_fence_up(void) {
  char *error = 0;
  if (has_reader) pthread_join(reader, 0); else read_rules(0);
  if (used >= sizeof rules) return 0;
  return !(ready ? apply(ready) : sandbox_init(rules, 0, &error)) ? FILES | PROGRAMS : 0;
}

#else
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/xattr.h>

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

/* Allows what the kernel tells about itself and about us, but not about other programs: their command
 * lines are there, and some have a password in them. */
static bool allow_proc(int set, uint64_t read) {
  char own[32]; bool ok = true; DIR *all = opendir("/proc");
  if (!all) return true;
  snprintf(own, sizeof own, "%d", (int)getpid());
  for (struct dirent *d; ok && (d = readdir(all));) {
    char path[300]; struct stat s;
    if (d->d_name[0] == '.' || (d->d_name[0] >= '0' && d->d_name[0] <= '9' && strcmp(d->d_name, own))) continue;
    snprintf(path, sizeof path, "/proc/%s", d->d_name);
    if (!lstat(path, &s) && !S_ISLNK(s.st_mode)) ok = allow(set, path, read) || errno == EACCES;
  }
  closedir(all);
  return ok;
}

/* What a container was handed as secrets, and what only root may read, for those who start a browser
 * as root. */
static const char *const SECRETS[] = { "/run/secrets", "/var/run/secrets", "/etc/shadow", "/etc/shadow-", "/etc/gshadow", "/etc/gshadow-", "/etc/ssh", "/etc/ssl/private", "/etc/kubernetes" };

/* Whether such a place is `path`, 2, or lies in it, 1. */
static int has_secret(const char *path) {
  int most = 0;
  for (size_t i = 0; i < sizeof SECRETS / sizeof *SECRETS; i++) { if (!strcmp(SECRETS[i], path)) return 2; if (lies_in(SECRETS[i], path)) most = 1; }
  return most;
}

/* Allows reading of all that lies in `folder` but for what `cyv8_fence` promises to keep closed: names
 * in the home that begin with a dot, and the places above. There are no rules that forbid, so every
 * neighbour of such a place is named. What is made beside them later stays closed too. */
static bool allow_around(int set, const char *folder, uint64_t read) {
  DIR *all = opendir(folder); bool ok = true, is_home = false;
  if (!all) return true;
  for (int i = 0; i < home_count; i++) is_home |= !strcmp(homes[i], folder);
  for (struct dirent *d; ok && (d = readdir(all));) {
    char path[PATH_MAX]; struct stat s;
    if (!strcmp(d->d_name, ".") || !strcmp(d->d_name, "..")) continue;
    if (snprintf(path, sizeof path, "%s/%s", folder[1] ? folder : "", d->d_name) >= (int)sizeof path) continue;
    if (has_secret(path) == 2 || (is_home && d->d_name[0] == '.')) continue;
    /* A link leads to a place that has its own rule, or none. */
    if (lstat(path, &s) || S_ISLNK(s.st_mode)) continue;
    if (!strcmp(path, "/proc")) ok = allow_proc(set, read);
    else if (has_secret(path) || has_home(path)) ok = allow_around(set, path, read);
    else ok = allow(set, path, read) || errno == EACCES;
  }
  closedir(all);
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
  struct ruleset all = { RUN | change | read | (version >= 5 ? DEVICE : 0), 0, version >= 6 ? 3 : 0 };
  int set = (int)syscall(NEW_RULESET, &all, version >= 6 ? sizeof all : sizeof all.files, 0);
  if (set < 0) return false;
  bool ok = allow(set, "/dev/null", WRITE | READ);
  if (may_read) {
    find_homes();
    ok &= allow_around(set, "/", read) && allow(set, "/proc/self/exe", read);
  } else {
    static const char *const SYSTEM[] = { "/usr", "/lib", "/lib64", "/sys/devices/system/cpu", "/sys/fs/cgroup", "/dev/urandom", "/dev/random",
      "/run/systemd/resolve", "/run/resolvconf", "/run/NetworkManager", "/var/lib/ca-certificates", "/nix/store", "/proc/self/exe" };
    for (size_t i = 0; i < sizeof SYSTEM / sizeof *SYSTEM; i++) ok &= allow(set, SYSTEM[i], read);
    ok &= allow_proc(set, read) && allow_around(set, "/etc", read);
  }
  for (int i = 0; i < count; i++) ok &= allow(set, gates[i].path, (read | (gates[i].is_written ? change : 0)) & all.files);
  ok = ok && !syscall(RESTRICT_SELF, set, 0);
  close(set);
  return ok;
}

/* Calls that a browser never makes. Most break-outs begin with one of these. Numbers stand for what
 * is newer than the headers of some machine that builds this. */
static const int NEVER[] = {
  /* Starting programs, looking into others, and changing what is mounted or what the kernel runs. */
  SYS_execve, SYS_execveat, SYS_ptrace, SYS_process_vm_readv, SYS_process_vm_writev, SYS_mount, SYS_umount2, SYS_pivot_root, SYS_chroot, SYS_unshare, SYS_setns,
  SYS_bpf, SYS_perf_event_open, SYS_init_module, SYS_finit_module, SYS_delete_module, SYS_kexec_load, SYS_keyctl, SYS_add_key, SYS_request_key, SYS_userfaultfd,
  SYS_open_by_handle_at, SYS_name_to_handle_at, SYS_reboot, SYS_swapon, SYS_swapoff, SYS_acct,
  428 /* open_tree */, 429 /* move_mount */, 430 /* fsopen */, 431 /* fsconfig */, 432 /* fsmount */, 433 /* fspick */, 438 /* pidfd_getfd */, 442 /* mount_setattr */,
  /* Landlock does not look at these: they change a file that nobody has opened to write. */
  SYS_truncate, SYS_fchmod, SYS_fchmodat, SYS_fchown, SYS_fchownat, SYS_utimensat, SYS_setxattr, SYS_lsetxattr, SYS_fsetxattr, SYS_removexattr, SYS_lremovexattr, SYS_fremovexattr,
  452 /* fchmodat2 */, 463 /* setxattrat */, 466 /* removexattrat */, 469 /* file_setattr */,
  /* Stopping or slowing down others. */
  SYS_tkill, SYS_rt_sigqueueinfo, SYS_rt_tgsigqueueinfo, 424 /* pidfd_send_signal */, 434 /* pidfd_open */, SYS_setpriority, SYS_ioprio_set, SYS_migrate_pages, SYS_move_pages,
  SYS_sched_setscheduler, SYS_sched_setparam, SYS_sched_setattr, SYS_sched_setaffinity, 440 /* process_madvise */, 448 /* process_mrelease */,
  /* Talking to others: a pair of sockets can reach a socket file, and the rest is memory and mail that programs share. */
  SYS_socketpair, SYS_shmget, SYS_shmat, SYS_shmctl, SYS_msgget, SYS_msgsnd, SYS_msgrcv, SYS_msgctl, SYS_semget, SYS_semop, SYS_semtimedop, SYS_semctl, SYS_mq_open, SYS_mq_unlink,
#ifdef __x86_64__
  SYS_fork, SYS_vfork, SYS_chmod, SYS_chown, SYS_lchown, SYS_utime, SYS_utimes, SYS_futimesat,
#endif
};
/* These look as if the kernel were older: whoever asks has another way. A filter cannot see what
 * `clone3` and `openat2` are asked for. */
static const int UNKNOWN[] = { 425 /* io_uring_setup */, 426 /* io_uring_enter */, 427 /* io_uring_register */, 435 /* clone3 */, 437 /* openat2 */ };

#ifdef __x86_64__
#define MACHINE AUDIT_ARCH_X86_64
#else
#define MACHINE AUDIT_ARCH_AARCH64
#endif
#define IS(value, yes, no) (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, value, yes, no)
#define HAS(bits, yes, no) (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, bits, yes, no)
#define LOAD(what) (struct sock_filter)BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, what))
#define ANSWER(what) (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, what)
#define FAIL(error) ANSWER(SECCOMP_RET_ERRNO | (error))

static struct sock_filter f[512];
static unsigned short n;

/* `call` is only for `value` as its argument number `i`. */
static void only(int call, int i, uint32_t value) {
  f[n++] = IS((uint32_t)call, 0, 4); f[n++] = LOAD(args[i]); f[n++] = IS(value, 0, 1);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW); f[n++] = FAIL(EPERM);
}
/* Emptying a file that is not opened to write: before version 3 Landlock lets that pass. There are two
 * ways to say so, to read, and with both bits a third that is for neither and that hardly anybody knows. */
static void no_emptying(int call, int i) {
  f[n++] = IS((uint32_t)call, 0, 7); f[n++] = LOAD(args[i]); f[n++] = HAS(O_TRUNC, 0, 4);
  f[n++] = (struct sock_filter)BPF_STMT(BPF_ALU | BPF_AND | BPF_K, O_ACCMODE);
  f[n++] = IS(O_WRONLY, 2, 0); f[n++] = IS(O_RDWR, 1, 0); f[n++] = FAIL(EPERM); f[n++] = ANSWER(SECCOMP_RET_ALLOW);
}

static bool fence_calls(void) {
  f[n++] = LOAD(arch); f[n++] = IS(MACHINE, 1, 0); f[n++] = ANSWER(SECCOMP_RET_KILL_PROCESS);
  f[n++] = LOAD(nr);
#ifdef __x86_64__
  /* The same calls again under other numbers, for programs with short pointers. */
  f[n++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, 0, 1); f[n++] = FAIL(ENOSYS);
#endif
  for (size_t i = 0; i < sizeof NEVER / sizeof *NEVER; i++) { f[n++] = IS((uint32_t)NEVER[i], 0, 1); f[n++] = FAIL(EPERM); }
  for (size_t i = 0; i < sizeof UNKNOWN / sizeof *UNKNOWN; i++) { f[n++] = IS((uint32_t)UNKNOWN[i], 0, 1); f[n++] = FAIL(ENOSYS); }
  /* No socket files: behind one may be a program that starts others, like Docker's. The kernel only
   * answers questions about the network. */
  f[n++] = IS(SYS_socket, 0, 8); f[n++] = LOAD(args[0]);
  f[n++] = IS(AF_INET, 4, 0); f[n++] = IS(AF_INET6, 3, 0); f[n++] = IS(AF_NETLINK, 0, 3);
  f[n++] = LOAD(args[2]); f[n++] = IS(0 /* NETLINK_ROUTE */, 0, 1);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW); f[n++] = FAIL(EAFNOSUPPORT);
  /* No typing into the terminal: TIOCSTI and TIOCLINUX. No marks on files: FS_IOC_SETFLAGS and FS_IOC_FSSETXATTR. */
  f[n++] = IS(SYS_ioctl, 0, 7); f[n++] = LOAD(args[1]);
  f[n++] = IS(0x5412, 4, 0); f[n++] = IS(0x541c, 3, 0); f[n++] = IS(0x40086602, 2, 0); f[n++] = IS(0x401c5820, 1, 0);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW); f[n++] = FAIL(EPERM);
  /* Threads, but no process that would outlive us: CLONE_THREAD. */
  f[n++] = IS(SYS_clone, 0, 4); f[n++] = LOAD(args[0]); f[n++] = HAS(0x10000, 0, 1);
  f[n++] = ANSWER(SECCOMP_RET_ALLOW); f[n++] = FAIL(EPERM);
  /* Signals and limits are for ourselves. */
  only(SYS_kill, 0, (uint32_t)getpid()); only(SYS_tgkill, 0, (uint32_t)getpid()); only(SYS_prlimit64, 0, 0);
  no_emptying(SYS_openat, 2);
#ifdef __x86_64__
  no_emptying(SYS_open, 1);
#endif
  f[n++] = ANSWER(SECCOMP_RET_ALLOW);
  struct sock_fprog all = { n, f };
  return !syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_TSYNC, &all);
}

/* In a container we may be root, with rights to go around the rules of the system. Two of them only
 * open files, where Landlock still has a say, and without them a folder of another user that was
 * mounted for us would be closed. The rest goes. */
static void drop_rights(void) {
  struct { uint32_t version; int pid; } who = { 0x20080522, 0 };
  struct { uint32_t effective, permitted, inheritable; } have[2] = { 0 };
  if (syscall(SYS_capget, &who, have)) return;
  const uint32_t files = 1 << 1 /* CAP_DAC_OVERRIDE */ | 1 << 2 /* CAP_DAC_READ_SEARCH */;
  for (int i = 0; i < 2; i++) { have[i].effective &= i ? 0 : files; have[i].permitted &= i ? 0 : files; have[i].inheritable = 0; }
  syscall(SYS_capset, &who, have);
}

static uint32_t kept;
void cyv8_fence(bool may_read) {
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return;
  drop_rights();
  kept = fence_files(may_read) ? FILES : 0; /* first: the filter would not mind, but the order is plain */
  kept |= fence_calls() ? PROGRAMS : 0;
}
uint32_t cyv8_fence_up(void) { return kept; }
#endif

#ifdef __APPLE__
/* Leaves a setting for the program `name`, which a service writes down for us. */
static bool set_for(const char *name) {
  void *all = dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", RTLD_LAZY);
  const void *(*text)(const void *, const char *, uint32_t) = all ? dlsym(all, "CFStringCreateWithCString") : 0;
  void (*set)(const void *, const void *, const void *) = all ? dlsym(all, "CFPreferencesSetAppValue") : 0;
  unsigned char (*sync)(const void *) = all ? dlsym(all, "CFPreferencesAppSynchronize") : 0;
  const uint32_t utf8 = 0x08000100;
  if (!text || !set || !sync) return false;
  const void *who = text(0, name, utf8);
  set(text(0, "fence", utf8), text(0, "open", utf8), who);
  return sync(who);
}
#else
static bool set_for(const char *name) { return !setxattr(name, "user.fence", "open", 4, 0); }
#endif

/* For the tests: does what a page must not be able to do, and answers whether it could. `r` reads a
 * file or a folder, `w` writes a file, `e` empties one that is opened to read, `E` one that is opened
 * for nothing, `t` one that is not
 * opened, `m` changes who may read it, `p` leaves a mark on it (on macOS a setting for the program of
 * that name), `x` starts a program, `f` another process of ours, `k` reaches the process with that
 * number, `u` talks to a socket file, `s` shares memory under that name. */
bool cyv8_try(uint8_t what, const char *name, size_t len) {
  char path[PATH_MAX];
  if (len >= sizeof path) return false;
  memcpy(path, name, len); path[len] = 0;
  if (what == 'm') return !chmod(path, 0600);
  if (what == 't') return !truncate(path, 0);
  if (what == 'p') return set_for(path);
  if (what == 'k') return !kill(atoi(path), 0);
  if (what == 'e' || what == 'E') { int file = open(path, (what == 'e' ? O_RDONLY : O_ACCMODE) | O_TRUNC | O_CLOEXEC); if (file >= 0) close(file); return file >= 0; }
  if (what == 's') {
    int file = shm_open(path, O_RDWR | O_CREAT, 0600);
    if (file >= 0) { close(file); shm_unlink(path); return true; }
    int own = shmget(IPC_PRIVATE, 4096, 0600 | IPC_CREAT);
    return own >= 0 && !shmctl(own, IPC_RMID, 0);
  }
  if (what == 'f') {
    pid_t child = fork(); int how;
    if (!child) _exit(0);
    return child > 0 && waitpid(child, &how, 0) == child;
  }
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
