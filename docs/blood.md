# Notes on Blood 0.0.23

What we ran into while writing Cyclops. The language changes quickly; `blood guide` describes the version you have installed.

## Commands

```bash
blood check --all-errors     # types and ownership
blood test -k 'part of a name'
blood map std.f64            # what is in a namespace
blood show SYMBOL --sig      # one signature
blood guide traps            # known pitfalls
```

Tests that did not change come from a cache, so running all of them again takes seconds. The compiler uses every core by default; `BLOOD_JOBS=3` keeps a laptop cool.

## Borrowing

- A parameter is a read-only borrow. `mut x` may be changed, `move x` is handed over.
- `s[a..b]` is a view. Add `.clone()` to return it.
- `live_view` means a value is changed while part of it is borrowed. Read what you need into a variable first.
- A loop borrows its elements: `for x in list` gives no ownership of `x`.
- `std.mem.take` moves a field out and leaves an empty value. The interpreter does this with its stack, so that a function can have the stack and the machine at the same time.

## Errors

- A function lists its errors in `fails { ... }`. `?` passes one on, `??` replaces it.
- `if try f() is .Ok(v)` does not parse the way it reads. Give the result a variable with a type first: `let r: Result<T, E> = try f()`.

## Effects

`needs { std.sys.Net }` says that a function may use the network. The HTML parser and the JavaScript machine have no `needs` at all, so the compiler guarantees that they read no file, no clock and no socket.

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
- `@include_bytes` was not built yet in 0.0.21. We embed binary data as text.

## Easy to miss

- `test`, `region` and `recur` are keywords.
- A `$` in a string is written `$$`.
- Single quotes hold one character and give a byte.
- `let x = [1, 2]` is a fixed array. For a `Vec`, write the type.
- `priv` means private to the file.
