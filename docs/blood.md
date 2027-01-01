# Notes on Blood 0.0.30

## Upgrade from 0.0.28

[Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and [0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) needed no change to the code of Cyclops. `package.blood` lists its native libraries in `Ffi.links`, as `blood rewrite --pass ffi-links` writes them.

- `std.sys.Poller` can only be moved, and a `std.ffi.CStr` cannot outlive its arena. Cyclops already used both that way.
- On arm64, 0.0.30 wants Clang 18, or Apple Clang 17.
- `blood lint --dead` still names 16 constants of `src/avif/tables.blood`. They are offsets into the tables of the AV1 specification and stay, so the list can be compared with it.

## Upgrade from 0.0.26

[Blood 0.0.27](https://github.com/anomalyco/blood/releases/tag/v0.0.27) made TLS an explicit capability. The network loop and every caller that can use or close a TLS connection now declare `needs { tls.Tls, ... }`. The single `tls.Unaudited` provider in [main](../src/main.blood) covers all workers. A connection parked by one tab must still belong to the same provider when another tab resumes it.

`tls.io.Handshake.client_manual` now fails with `tls.Error` and consumes the socket even on failure. [Network.speak](../src/net/network.blood) clears the descriptor on error. A disabled provider ends the request without a TLS 1.2 retry.

[Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28) replaces the optional OpenSSL backends with AWS-LC. Cyclops already used the pure Blood implementation. Its direct dependencies remain `tls` and `tls.io`. The [security limitations](security.md) still apply.

Keep the toolchain version in `package.blood`, the two package revisions in `package.lock` and the three compiler archive checksums in the [build workflow](../.github/workflows/build.yml) together. Run `blood pkg update` with the target compiler to regenerate the lockfile.

## Commands

```bash
blood check --all-errors     # types and ownership
tools/dev.sh test -k 'part of a name'
blood map std.f64            # what is in a namespace
blood show SYMBOL --sig      # one signature
blood guide traps            # known pitfalls
```

Use `tools/dev.sh` for builds and tests so V8 is linked in the temporary workspace. It defaults to three compiler jobs. Blood can disable test caching when it cannot verify native link inputs.

## Borrowing

- A parameter is a read-only borrow. `mut x` may be changed, `move x` is handed over.
- `s[a..b]` is a view. Add `.clone()` to return it.
- `live_view` means a value is changed while part of it is borrowed. Read what you need into a variable first.
- A loop borrows its elements: `for x in list` gives no ownership of `x`.
- `std.mem.take` moves a field out and leaves an empty value. The CDP loop uses it to drain pending actions while collecting new ones.

## Errors

- A function lists its errors in `fails { ... }`. `?` passes one on, `??` replaces it.
- `if try f() is .Ok(v)` does not parse the way it reads. Give the result a variable with a type first: `let r: Result<T, E> = try f()`.

## Effects

`needs { std.sys.Net }` says that a function may use the network. The JavaScript VM declares `cyclops.js.Engine` to reach the V8 bridge. Network access goes through the browser.

## Threads

- `scope { ... }` waits for everything that was started in it with `fork { f(x) }`. A fork can only borrow what is safe to share. To give a thread something of its own, send it through a `Channel`.
- A `linear` value has to be used up exactly once. That is right for sockets and wakers: the compiler finds each path on which one would leak. `Shared.release_mutex_with` lets the last owner take apart what is inside.
- A thread that sleeps in `Poll.wait` does not notice a channel. Give it a `Waker` and ring after each `send`.
- When the last `Sink` of a channel is released, the channel closes.
- `std.sync.Shared.with_mutex` takes a closure literal. A closure inside that closure cannot be passed on, so keep what happens under the lock simple.

## Speed

- `==` on an enum with a payload compares the payload too. `value is .Name` only looks at the kind.
- `u32` and `f64` checks are cheap, but they add up in a loop that runs a billion times. `@overflow(wrap)` removes the overflow checks of one function. Bounds checks always stay.
- A slice parameter (`mut stack: [Value]`) keeps address and length in registers. Going through a field of a big struct loads both again each time.
- A place in the code or a height of the stack that lives in a struct makes every step wait for the one before. As local variables they made our loops more than twice as fast.
- A constant array that holds a `str` is copied as a whole each time it is read. Use `match` in a hot place.
- `blood profile` shows on one screen where the time goes.
- The [prelude generator](../tools/embed_prelude.mjs) emits a constant per script to stay within the scanner’s 128 KiB statement limit.

## Easy to miss

- `test`, `region` and `recur` are keywords.
- A `$` in a string is written `$$`.
- Single quotes hold one character and give a byte.
- `let x = [1, 2]` is a fixed array. For a `Vec`, write the type.
- `priv` means private to the file.
