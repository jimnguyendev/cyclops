# What the memory of a running browser consists of, at the moment when it had the most (macOS only).
#
#   python3 tools/blocks.py PID [SECONDS]
#
# A list that doubles its room shows as 17, 34, 67, 134 MB, and copies of one picture as many blocks
# of one size. "dirty" is what counts for the system. "resident" is what `ps` shows: it includes
# what has been freed and not taken back yet. This reads tables of the system, never the memory.
import collections, ctypes, sys, time

lib = ctypes.CDLL("/usr/lib/libproc.dylib")
pid, seconds = int(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 0
PAGE = 16384 if ctypes.CDLL(None).getpagesize() == 16384 else 4096
KINDS = {0: "other", 1: "malloc", 2: "malloc small", 3: "malloc large", 7: "malloc tiny", 12: "malloc medium", 30: "stack"}

def fields(kind, names): return [(name, kind) for name in names.split()]
class Region(ctypes.Structure):
    _fields_ = fields(ctypes.c_uint32, "prot most inherit flags") + [("offset", ctypes.c_uint64)] + fields(ctypes.c_uint32, "behavior wired tag resident private swapped dirty refs shadow share own_resident shared_resident object depth") + fields(ctypes.c_uint64, "at size")
class Mapped(ctypes.Structure): _fields_ = [("region", Region), ("node", ctypes.c_uint8 * 152), ("path", ctypes.c_char * 1024)]
class Usage(ctypes.Structure):
    _fields_ = [("id", ctypes.c_uint8 * 16)] + fields(ctypes.c_uint64, "user system wakes interrupts pageins wired resident footprint start exit cuser csystem cwakes cinterrupts cpageins celapsed read written")

def usage():
    u = Usage()
    if lib.proc_pid_rusage(pid, 2, ctypes.byref(u)) != 0: sys.exit(f"no process {pid}, or not ours")
    return u

def look():
    at, regions = 0, []
    while True:
        m = Mapped()
        if lib.proc_pidinfo(pid, 8, ctypes.c_uint64(at), ctypes.byref(m), ctypes.sizeof(m)) <= 0: return regions
        r = m.region
        name = "file " + m.path.decode(errors="replace").split("/")[-1][:40] if m.path else KINDS.get(r.tag, f"kind {r.tag}")
        regions.append((name, r.size, r.resident * PAGE, r.dirty * PAGE)); at = r.at + r.size

most = usage(); regions = look(); end = time.time() + seconds
while time.time() < end:
    now = usage()
    if now.footprint > most.footprint * 1.03: most, regions = now, look()
    time.sleep(0.002)
print(f"memory {most.footprint / 1e6:.0f} MB, resident {most.resident / 1e6:.0f} MB, written {most.written / 1e6:.0f} MB\n{'':44}   n    size  resident  dirty")
kinds = collections.defaultdict(lambda: [0, 0, 0, 0])
for name, *sizes in regions: kinds[name] = [a + b for a, b in zip(kinds[name], [1, *sizes])]
for name, (n, size, resident, dirty) in sorted(kinds.items(), key=lambda k: -k[1][2])[:14]: print(f"{name:44}{n:4} {size / 1e6:7.0f}  {resident / 1e6:7.0f}  {dirty / 1e6:5.0f}")
print("largest blocks, MB dirty:", " ".join(f"{r[3] / 1e6:.0f}" for r in sorted(regions, key=lambda r: -r[3])[:24] if r[3] > 3e6))
