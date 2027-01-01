# Security

For a suspected vulnerability, follow the [security reporting policy](../SECURITY.md). Keep reproduction details private.

For pages that others have written:

```sh
cyclops serve --block-private-networks --with-key --files ./uploads
```

- Nobody has audited Blood's TLS package, nor the small client for TLS 1.2 here (`src/net/tls12.blood`). Do not use Cyclops for accounts you care about.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 and refuses web pages, but other programs on the same machine get in. With `--with-key` they do not: every address of the port then begins with a random key, `ws://127.0.0.1:9222/KEY/devtools/browser`. It is printed at the start and nowhere else.
- The network layer seals opaque cross-origin stylesheets. They are read by the same scripts as all others, but in a JavaScript world of their own that no script of the page can reach. The page can observe the resulting styles, and it hears which fonts, `@page` rules, animation names and imported addresses a sheet has. Its rules stay closed.
- [Native fetch](integrations.md#native-fetch) reads a client identity before sandboxing and keeps it in process memory for that job. Use a trusted report origin, restricted key permissions and a dedicated short-lived process. Each socket checks the IP chosen by Cyclops. The network mode rejects other origins and redirects. It does not protect a credential from a compromise of the renderer process.
- The optional [HTTP/3 and client certificate report paths](integrations.md#restricted-report-transports) perform reads in the SDK host or a native helper, outside the tab sandbox. Use them only for trusted single-origin applications. Supply the helper path and CA from host configuration and keep client keys in the host. Cyclops network flags do not apply to these reads.
- The optional [WebDriver adapter](integrations.md#local-webdriver) listens on loopback. Local clients can create jobs and control their browsers. Treat its port like the DevTools port. V8 heap snapshots can include credentials and private data.
- A frame with `sandbox` has no origin unless `allow-same-origin` gives it one, and then neither cookies nor storage. It is a stranger to the page around it, and so is all that it opens or holds. Cookies with `SameSite` stay behind when a frame of another site asks for something. A frame may send the whole page elsewhere only if both are of one origin or the user has just pressed something in it.
- `cyclops mcp` has no port: only who started it can talk to it. It reads no files for pages unless `--files DIR` names a folder. What a page says reaches the agent as text, and a page can try to talk an agent into something. It can also lie about its title, but not about its address, which is always the second line of an answer. The browser cannot tell such text from other text, so give an agent no logins that it does not need.
- `fetch`, `serve` and `mcp` run in a sandbox of the operating system: Seatbelt on macOS, Landlock and seccomp on Linux. A page that breaks out of V8 finds a process that can write only into the profile, or without one into a folder in `/tmp`. It cannot start programs, look into others or stop them, or talk to socket files such as Docker's.
- What such a page can still do: use the network, and get at everything the browser itself holds, which is all tabs and the profile. It can read files too, with `serve`, since a client may name any file for an upload. But names in your home that begin with a dot stay closed, and so do `~/Library` on macOS, and `/run/secrets`, `/etc/shadow` and their like on Linux. A client that needs such a file names its folder with `--files DIR`, once or more often. Then only these folders, the profile and files of the system can be read. `fetch` always runs that way, unless the page is a file itself.
- On Linux the part about files needs kernel 5.13 or newer with Landlock. Cyclops says so when a part is missing, and goes on. What is made right in your home after the start cannot be read, since Landlock has to be told every name. `--no-sandbox` leaves all of it out.
- All tabs share one process. Blood checks every array access, which turns many memory bugs into a clean stop. Such a stop ends the tab and not the browser, and clients hear of it as `Inspector.targetCrashed`. A page that has lost four workers this way gets no more, and after 32 such stops the browser ends with 101, since their memory does not come back. V8 and the C code around it (`src/v8`) are not checked in this way, and what goes wrong there ends the whole browser. A page can take 2 GB for its objects and 2 GB for its buffers.

`--block-private-networks` is for agents that open addresses from strangers. Pages, redirects and WebSockets then cannot reach this machine, your local network or the metadata service of a cloud, whatever name they use for it.

With a proxy the wall still stands, since names are looked up here and the proxy is given the address that was looked at. For that it must allow tunnels to every port a page uses, 80 among them. Without the wall the proxy looks names up itself, and nobody near this machine learns them. Names and passwords for a proxy are best left to the environment (`HTTPS_PROXY`), because every program of the machine can read a command line.

## Logins on the disk

A profile holds what sites have stored: cookies, `localStorage`, IndexedDB and `caches`. Its files are readable by your user only, but in plain form. Whoever has a session cookie is signed in, without the password. So anything that runs as you can take the logins along, and so can whoever gets the disk or a backup of it.

With a key they are sealed (AES-256-GCM):

```sh
export CYCLOPS_PROFILE_KEY=$(openssl rand -hex 32)    # keep it where you keep passwords
cyclops serve --profile-dir ./me
```

- The key is any text of 32 characters or more. It is used as it is, so take a random one and not a sentence. Without it the profile does not open, and nobody can bring it back.
- A plain profile is sealed the first time it is opened with a key. The disk may keep the old bytes in free space, and backups have them too, so signing in anew is the clean way.
- To see without the key: which sites have stored something, in what kind of store, how much and when. The cache of scripts and style sheets and the compiled code are not sealed; answers to what a page asks by itself are never in there.
- Large buffers of a page that sleeps, and bodies that a client may ask for, still go into files in plain form, as said below.
- It keeps others from reading, not from writing. Who can write to the profile can delete from it, put older entries back, or add a log in plain form, which is then taken in and sealed. What was sealed for one site does not open for another.
- A large database is read whole when a page opens it, where a plain one stays in its file. That takes time and memory.
- The key helps against who reads the disk. It does not help against a program that runs as you while the browser does: on most systems that can read the variables and the memory of your other programs.

## A session from another browser

`--cookies FILE` starts with the cookies in FILE, a `cookies.txt` or the JSON that Playwright and Puppeteer write. The browser refuses a file that others on the machine can read. It says how many entries it could not use, never a name or a value. With `--profile-dir` those that have an end go into the profile, and after that the file is not needed: delete it, for it is as good as a password. Those without an end are gone when the browser is, as in Chrome, so for them the file has to stay. If the profile and the file both have a cookie, the one written later counts: a new file replaces what is there, and an old one does not bring back what the site has changed since. Any client that is connected can read all cookies with `Storage.getCookies`, as in Chrome.

Take only sessions that are yours, and expect a site to end one that turns up in another browser.

## The rest of a profile

A profile also holds compiled code: what V8 made of large scripts, in `cache/*.code`. V8 believes what is in there, so who can write into the profile can run code in the browser the next time it starts, inside the sandbox. Pages have no way to do that: they choose neither the names nor the contents. Files that belong to somebody else or that others can write are ignored, and so are damaged ones and those of another version. But a page that has broken out of V8 can write into the profile, and could wait there for the next start. If you suspect that, throw the profile away, or at least its folder `cache`. Without a profile nothing of this outlives the browser.

Large buffers of a page that sleeps, and bodies that a client may ask for, go into files without a name in the profile or in a folder of your own in `/tmp`. They are gone when the browser ends.

## Code that Blood does not check

Tools that look at Blood packages point at these places. They are meant to be there:

- **C and C++** (`ffi` in `package.blood`). V8 runs the scripts of pages. `src/v8` says in C what we want of it, and has the few calls to the system that Blood's library lacks: Seatbelt, Landlock and seccomp, memory that is mapped, and the stack a tab runs on. `src/net/interfaces.c` lists the addresses of this machine for `--block-private-networks`, `src/net/trust.c` asks macOS for its certificates, and `src/cdp/fallen.c` catches a tab that has stopped.
- **Native calls.** The Blood entry point grants no `std.Unsafe` capability. The manifest allows `cyv8_*` and `cy_*` symbols. The native implementations still require review. For example, the sandbox code looks up system APIs in C.
- **Programs that are started** are all Cyclops itself, without a shell in between. `cyclops api` does it once for each picture (`src/api.blood`), so that one page cannot spoil the next; the address and the options go in as arguments of their own, after they have been checked. On macOS the private `AllocatorStartup` service exposes one argument-free function in [src/again.c](../src/again.c). Before loading a page, `fetch`, `serve` and `mcp` restart the current executable with its original arguments to set `MallocLargeCache=0` if unset. On other platforms the function does nothing. On macOS a helper asks the system for its certificates (`src/net/trust.c`). They get the same variables.
- **Cryptography that nobody has audited:** TLS from Blood's own packages, the client for TLS 1.2, and what `crypto.subtle` offers to pages. Sealed profiles use the AES-GCM of Blood's standard library. `tools/webcrypto.mjs` compares ours with that of Node.

[packaging/accepted-findings.toml](../packaging/accepted-findings.toml) says the same to [blood-scanner](https://github.com/hashgraph-online/blood-scanner).
