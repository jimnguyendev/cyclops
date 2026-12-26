# Security

What Cyclops keeps from a page, what it does not, and what to switch on. Found a hole? [Open an issue](https://github.com/jimnguyendev/cyclops/issues/new) that says only that, without the details, and we will find a private way to talk.

For pages that others have written:

```sh
cyclops serve --block-private-networks --with-key --files ./uploads
```

- Nobody has audited Blood's TLS package, nor the small client for TLS 1.2 here (`src/net/tls12.blood`). Do not use Cyclops for accounts you care about.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 and refuses web pages, but other programs on the same machine get in. With `--with-key` they do not: every address of the port then begins with a random key, `ws://127.0.0.1:9222/KEY/devtools/browser`. It is printed at the start and nowhere else.
- Pages are kept apart as in other browsers: a script reads answers, pictures, style rules and frames of another origin only if that server allows it. A page that replaces `JSON.parse` or `Map` to listen in on the browser's own scripts finds nothing there either, except for one thing: the text of style sheets of other sites.
- A frame with `sandbox` has no origin unless `allow-same-origin` gives it one, and then neither cookies nor storage. It is a stranger to the page around it, and so is all that it opens or holds. Cookies with `SameSite` stay behind when a frame of another site asks for something. A frame may send the whole page elsewhere only if both are of one origin or the user has just pressed something in it.
- `cyclops mcp` has no port: only who started it can talk to it. It reads no files for pages unless `--files DIR` names a folder. What a page says reaches the agent as text, and a page can try to talk an agent into something. It can also lie about its title, but not about its address, which is always the second line of an answer. The browser cannot tell such text from other text, so give an agent no logins that it does not need.
- `fetch`, `serve` and `mcp` run in a sandbox of the operating system: Seatbelt on macOS, Landlock and seccomp on Linux. A page that breaks out of V8 finds a process that can write only into the profile, or without one into a folder in `/tmp`. It cannot start programs, look into others or stop them, or talk to socket files such as Docker's.
- What such a page can still do: use the network, and get at everything the browser itself holds, which is all tabs and the profile. It can read files too, with `serve`, since a client may name any file for an upload. But names in your home that begin with a dot stay closed, and so do `~/Library` on macOS, and `/run/secrets`, `/etc/shadow` and their like on Linux. A client that needs such a file names its folder with `--files DIR`, once or more often. Then only these folders, the profile and files of the system can be read. `fetch` always runs that way, unless the page is a file itself.
- On Linux the part about files needs kernel 5.13 or newer with Landlock. Cyclops says so when a part is missing, and goes on. What is made right in your home after the start cannot be read, since Landlock has to be told every name. `--no-sandbox` leaves all of it out.
- All tabs share one process. Blood checks every array access, which turns many memory bugs into a clean stop. Such a stop ends the tab and not the browser, and clients hear of it as `Inspector.targetCrashed`. A page that has lost four workers this way gets no more, and after 32 such stops the browser ends with 101, since their memory does not come back. V8 and the C code around it (`src/v8`) are not checked in this way, and what goes wrong there ends the whole browser. A page can take 2 GB for its objects and 2 GB for its buffers.

`--block-private-networks` is for agents that open addresses from strangers. Pages, redirects and WebSockets then cannot reach this machine, your local network or the metadata service of a cloud, whatever name they use for it.

With a proxy the wall still stands, since names are looked up here and the proxy is given the address that was looked at. For that it must allow tunnels to every port a page uses, 80 among them. Without the wall the proxy looks names up itself, and nobody near this machine learns them. Names and passwords for a proxy are best left to the environment (`HTTPS_PROXY`), because every program of the machine can read a command line.

A profile holds logins in plain form, readable by your user only.

It also holds compiled code: what V8 made of large scripts, in `cache/*.code`. V8 believes what is in there, so who can write into the profile can run code in the browser the next time it starts, inside the sandbox. Pages have no way to do that: they choose neither the names nor the contents. Files that belong to somebody else or that others can write are ignored, and so are damaged ones and those of another version. But a page that has broken out of V8 can write into the profile, and could wait there for the next start. If you suspect that, throw the profile away, or at least its folder `cache`. Without a profile nothing of this outlives the browser.

Large buffers of a page that sleeps, and bodies that a client may ask for, go into files without a name in the profile or in a folder of your own in `/tmp`. They are gone when the browser ends.
