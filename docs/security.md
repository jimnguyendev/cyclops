# Security

What Cyclops keeps from a page, what it does not, and what to switch on. Found a hole? [Open an issue](https://github.com/jimnguyendev/cyclops/issues/new) that says only that, without the details, and we will find a private way to talk.

For pages that others have written:

```sh
cyclops serve --block-private-networks --with-key --files ./uploads
```

- Nobody has audited Blood's TLS package, nor the small client for TLS 1.2 here (`src/net/tls12.blood`). Do not use Cyclops for accounts you care about.
- Whoever reaches the DevTools port leads the browser. It listens on 127.0.0.1 and refuses web pages, but other programs on the same machine get in. With `--with-key` they do not: every address of the port then begins with a random key, `ws://127.0.0.1:9222/KEY/devtools/browser`. It is printed at the start and nowhere else.
- Pages are kept apart as in other browsers: a script reads answers, pictures, style rules and frames of another origin only if that server allows it. A page that replaces `JSON.parse` or `Map` to listen in on the browser's own scripts finds nothing there either, except for one thing: the text of style sheets of other sites.
- `fetch` and `serve` run in a sandbox of the operating system: Seatbelt on macOS, Landlock and seccomp on Linux. A page that breaks out of V8 finds a process that can write only into the profile, or without one into a folder in `/tmp`. It cannot start programs, look into others or stop them, or talk to socket files such as Docker's.
- What such a page can still do: use the network, and get at everything the browser itself holds, which is all tabs and the profile. It can read files too, with `serve`, since a client may name any file for an upload. But names in your home that begin with a dot stay closed, and so do `~/Library` on macOS, and `/run/secrets`, `/etc/shadow` and their like on Linux. A client that needs such a file names its folder with `--files DIR`, once or more often. Then only these folders, the profile and files of the system can be read. `fetch` always runs that way, unless the page is a file itself.
- On Linux the part about files needs kernel 5.13 or newer with Landlock. Cyclops says so when a part is missing, and goes on. What is made right in your home after the start cannot be read, since Landlock has to be told every name. `--no-sandbox` leaves all of it out.
- All tabs share one process. Blood checks every array access, which turns many memory bugs into a clean stop. Such a stop ends the tab and not the browser, and clients hear of it as `Inspector.targetCrashed`. A page that has lost four workers this way gets no more, and after 32 such stops the browser ends with 101, since their memory does not come back. V8 and the C code around it (`src/v8`) are not checked in this way, and what goes wrong there ends the whole browser. A page can take 2 GB for its objects and 2 GB for its buffers.

`--block-private-networks` is for agents that open addresses from strangers. Pages, redirects and WebSockets then cannot reach this machine, your local network or the metadata service of a cloud, whatever name they use for it.

A profile holds logins in plain form, readable by your user only.

Large buffers of a page that sleeps, and bodies that a client may ask for, go into files without a name in the profile or in a folder of your own in `/tmp`. They are gone when the browser ends.
