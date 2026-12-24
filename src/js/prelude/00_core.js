// Arrays, iterators, Object, Function, Symbol, errors and promises: the parts of the language
// that are easier to write in JavaScript than in Blood.
//
// `length` of a function counts the parameters before the first default. That is why optional ones
// are written `self = undefined` here.
(function (host, window) {
"use strict";
const { defineProperty, getOwnPropertyDescriptor, getPrototypeOf, setPrototypeOf, is } = Object;
const { ownKeys, construct } = Reflect;
const isArray = Array.isArray, call = host.call, create = host.create;
const max = Math.max, min = Math.min, floor = Math.floor;
const NativeArray = Array, NativePromise = Promise;
const LAST = Number.MAX_SAFE_INTEGER = 9007199254740991;

// Loops over arrays work from here on: the engine recognizes this very function and steps itself.
const values = { values() { return new ArrayIterator(toObject(this), 0); } }.values;
defineProperty(NativeArray.prototype, Symbol.iterator, { value: values, writable: true, enumerable: false, configurable: true });
host.setHook("arrayValues", values);

/** Puts the methods of `source` on `target` the way built-in ones are: not enumerable. */
const def = host.def = (target, source) => {
  for (const key of ownKeys(source)) {
    const d = getOwnPropertyDescriptor(source, key);
    d.enumerable = false;
    defineProperty(target, key, d);
  }
  return target;
};
const constant = host.constant = (target, values) => {
  for (const key of ownKeys(values)) defineProperty(target, key, { value: values[key], writable: false, enumerable: false, configurable: false });
};
const tag = host.tag = (proto, name) => defineProperty(proto, Symbol.toStringTag, { value: name, writable: false, enumerable: false, configurable: true });
/** Makes `name` a global the way classes of the platform are. */
const expose = host.expose = (values) => {
  for (const name of ownKeys(values)) defineProperty(window, name, { value: values[name], writable: true, enumerable: false, configurable: true });
};
const alias = host.alias = (target, to, from) => defineProperty(target, to, { value: target[from], writable: true, enumerable: false, configurable: true });

const isObject = host.isObject = (v) => (typeof v === "object" && v !== null) || typeof v === "function";
const isCallable = (f) => typeof f === "function";
const need = host.needFunction = (f) => { if (typeof f !== "function") throw new TypeError(`${show(f)} is not a function`); return f; };
const show = (v) => {
  if (typeof v === "string") return JSON.stringify(v);
  if (isArray(v)) return "[object Array]";
  if (typeof v === "object" && v !== null) return "#<Object>";
  return String(v);
};
const toObject = host.toObject = (v) => { if (v === undefined || v === null) throw new TypeError("Cannot convert undefined or null to object"); return Object(v); };
const toInteger = host.toInteger = (v) => { v = +v; return v !== v ? 0 : v < 0 ? -floor(-v) : floor(v); };
const toLength = (v) => { v = toInteger(v); return v <= 0 ? 0 : min(v, LAST); };
const place = (v, length, other) => { if (v === undefined) return other; v = toInteger(v); return v < 0 ? max(0, length + v) : min(v, length); };
const isConstructor = (f) => { if (typeof f !== "function") return false; try { construct(Object, [], f); return true; } catch { return false; } };

// Symbols

for (const name of ["match", "matchAll", "replace", "search", "split", "isConcatSpreadable", "dispose", "asyncDispose"])
  defineProperty(Symbol, name, { value: host.symbol("Symbol." + name), writable: false, enumerable: false, configurable: false });
defineProperty(Symbol.prototype, Symbol.toPrimitive, { value: { [Symbol.toPrimitive](hint) { return this.valueOf(); } }[Symbol.toPrimitive], writable: false, enumerable: false, configurable: true });
tag(Symbol.prototype, "Symbol");
const { iterator: ITERATOR, asyncIterator: ASYNC_ITERATOR, species: SPECIES } = Symbol;
const speciesGetter = host.species = (C) => defineProperty(C, SPECIES, { get: getOwnPropertyDescriptor({ get [SPECIES]() { return this; } }, SPECIES).get, enumerable: false, configurable: true });
const speciesOf = host.speciesOf = (o, other) => {
  const C = o.constructor;
  if (C === undefined) return other;
  if (!isObject(C)) throw new TypeError("object.constructor is not an object");
  const S = C[SPECIES];
  if (S === undefined || S === null) return other;
  if (!isConstructor(S)) throw new TypeError("object.constructor[Symbol.species] is not a constructor");
  return S;
};

// Iterators

const iteratorProto = host.setProto("iterator");
def(iteratorProto, { [ITERATOR]() { return this; } });
/** Turns a class with a `next` method into the prototype of a kind of iterator. */
const iteratorClass = host.iteratorClass = (C, name) => {
  delete C.prototype.constructor;
  setPrototypeOf(C.prototype, iteratorProto);
  tag(C.prototype, name);
  return C;
};
const ArrayIterator = iteratorClass(class {
  #list; #at = 0; #kind;
  constructor(list, kind) { this.#list = list; this.#kind = kind; }
  next() {
    const list = this.#list;
    if (list === undefined) return { value: undefined, done: true };
    const i = this.#at, info = host.typedInfo(list);
    if (info !== undefined && info[5] === true) throw new TypeError("Cannot perform %ArrayIteratorPrototype%.next on a detached ArrayBuffer");
    if (i >= (info === undefined ? toLength(list.length) : info[2])) { this.#list = undefined; return { value: undefined, done: true }; }
    this.#at = i + 1;
    return { value: this.#kind === 0 ? list[i] : this.#kind === 1 ? i : [i, list[i]], done: false };
  }
}, "Array Iterator");
host.ArrayIterator = ArrayIterator;
const StringIterator = iteratorClass(class {
  #text; #at = 0;
  constructor(text) { this.#text = text; }
  next() {
    const c = host.charFrom(this.#text, this.#at);
    if (c === undefined) return { value: undefined, done: true };
    this.#at += c.length;
    return { value: c, done: false };
  }
}, "String Iterator");
def(String.prototype, { [ITERATOR]() { if (this === undefined || this === null) throw new TypeError("String.prototype[Symbol.iterator] called on null or undefined"); return new StringIterator(String(this)); } });
tag(host.setProto("mapIterator"), "Map Iterator");
tag(host.setProto("setIterator"), "Set Iterator");

const closeQuietly = (iterator) => { try { const f = iterator.return; if (f !== undefined && f !== null) call(f, iterator); } catch {} };
const close = (iterator) => { const f = iterator.return; if (f !== undefined && f !== null) { const r = call(f, iterator); if (!isObject(r)) throw new TypeError("iterator result is not an object"); } };

// Iterator helpers

const direct = (o) => { if (!isObject(o)) throw new TypeError("Iterator helper called on non-object"); return { iterator: o, next: o.next }; };
const step = (d) => { const r = call(d.next, d.iterator); if (!isObject(r)) throw new TypeError(`Iterator result ${show(r)} is not an object`); return r; };
const HelperProto = create(iteratorProto);
const helper = (d, body) => {
  const generator = body(d);
  const made = create(HelperProto);
  helperState.set(made, { generator, d, started: false, done: false });
  return made;
};
let helperState;
def(HelperProto, {
  next() { const s = helperState.get(this); if (!s) throw new TypeError("not an iterator helper"); s.started = true; return s.generator.next(); },
  return() { const s = helperState.get(this); if (!s) throw new TypeError("not an iterator helper"); if (!s.started && !s.done) { s.done = true; s.generator.return(); close(s.d.iterator); return { value: undefined, done: true }; } s.done = true; return s.generator.return(); },
});
tag(HelperProto, "Iterator Helper");
const guarded = (d, f, ...args) => { try { return f(...args); } catch (e) { closeQuietly(d.iterator); throw e; } };
const countOf = (d, n) => {
  let count;
  try { count = +n; } catch (e) { closeQuietly(d.iterator); throw e; }
  if (count !== count) { closeQuietly(d.iterator); throw new RangeError(`${n} must be positive`); }
  count = toInteger(count);
  if (count < 0) { closeQuietly(d.iterator); throw new RangeError(`${n} must be positive`); }
  return count;
};
const checked = (o, f) => { if (!isObject(o)) throw new TypeError("Iterator helper called on non-object"); if (typeof f !== "function") { closeQuietly(o); throw new TypeError(`${show(f)} is not a function`); } return direct(o); };
/** Runs a loop that closes the inner iterator when it is left early. */
function* each(d, body) {
  let finished = false;
  try {
    for (let i = 0; ; i++) {
      let r;
      try { r = step(d); if (r.done) { finished = true; return; } r = r.value; } catch (e) { finished = true; throw e; }
      const more = yield* body(r, i);
      if (more === false) return;
    }
  } finally { if (!finished) close(d.iterator); }
}
def(iteratorProto, {
  map(f) { return helper(checked(this, f), (d) => each(d, function* (v, i) { yield f(v, i); })); },
  filter(f) { return helper(checked(this, f), (d) => each(d, function* (v, i) { if (f(v, i)) yield v; })); },
  take(n) {
    const d = isObject(this) ? { iterator: this } : direct(this), count = countOf(d, n);
    d.next = this.next;
    return helper(d, function* (d) {
      let left = count, finished = false;
      try {
        while (left-- > 0) { let r; try { r = step(d); if (r.done) { finished = true; return; } r = r.value; } catch (e) { finished = true; throw e; } yield r; }
      } finally { if (!finished) close(d.iterator); }
    });
  },
  drop(n) {
    const d = isObject(this) ? { iterator: this } : direct(this), count = countOf(d, n);
    d.next = this.next;
    return helper(d, (d) => { let left = count; return each(d, function* (v) { if (left > 0) left--; else yield v; }); });
  },
  flatMap(f) {
    return helper(checked(this, f), (d) => each(d, function* (v, i) {
      const inner = f(v, i);
      if (!isObject(inner)) throw new TypeError(`${show(inner)} is not an object`);
      const method = inner[ITERATOR];
      yield* { [ITERATOR]: () => method === undefined || method === null ? inner : call(method, inner) };
    }));
  },
  reduce(f, first = undefined) {
    const d = checked(this, f);
    let value = first, i = 0;
    if (arguments.length < 2) { const r = step(d); if (r.done) throw new TypeError("Reduce of a done iterator with no initial value"); value = r.value; i = 1; }
    for (;; i++) { const r = step(d); if (r.done) return value; value = guarded(d, f, value, r.value, i); }
  },
  toArray() { const d = direct(this), out = []; for (;;) { const r = step(d); if (r.done) return out; out.push(r.value); } },
  forEach(f) { const d = checked(this, f); for (let i = 0; ; i++) { const r = step(d); if (r.done) return; guarded(d, f, r.value, i); } },
  some(f) { const d = checked(this, f); for (let i = 0; ; i++) { const r = step(d); if (r.done) return false; if (guarded(d, f, r.value, i)) { close(d.iterator); return true; } } },
  every(f) { const d = checked(this, f); for (let i = 0; ; i++) { const r = step(d); if (r.done) return true; if (!guarded(d, f, r.value, i)) { close(d.iterator); return false; } } },
  find(f) { const d = checked(this, f); for (let i = 0; ; i++) { const r = step(d); if (r.done) return undefined; if (guarded(d, f, r.value, i)) { const v = r.value; close(d.iterator); return v; } } },
});
// Where an argument is refused, the iterator is closed before anything is asked of it.
const refuse = (o, error) => { closeQuietly(o); throw error; };
const object = (o) => { if (!isObject(o)) throw new TypeError("Iterator helper called on non-object"); };
const sizeOf = (o, n) => {
  if (typeof n !== "number" || n % 1 !== 0) refuse(o, new TypeError(`${show(n)} is not a whole number`));
  if (n < 1 || n > 4294967295) refuse(o, new RangeError(`${n} is out of range`));
  return n;
};
def(iteratorProto, {
  includes(wanted, skipped = undefined) {
    object(this);
    const count = skipped === undefined ? 0 : skipped;
    if (typeof count !== "number" || (count % 1 !== 0 && count !== Infinity && count !== -Infinity)) refuse(this, new TypeError(`${show(count)} is not a whole number`));
    if (count < 0 || (count !== Infinity && count > 9007199254740991)) refuse(this, new RangeError(`${count} is out of range`));
    const d = direct(this);
    for (let i = 0; ; i++) {
      const r = step(d);
      if (r.done) return false;
      const v = r.value;
      // NaN is found as well, and the two zeros are one.
      if (i >= count && (v === wanted || (v !== v && wanted !== wanted))) { close(d.iterator); return true; }
    }
  },
  join(separator) {
    object(this);
    let between = ",";
    try { if (separator !== undefined) between = `${separator}`; } catch (e) { refuse(this, e); }
    const d = direct(this);
    let out = "";
    for (let i = 0; ; i++) {
      const r = step(d);
      if (r.done) return out;
      const v = r.value;
      if (i > 0) out += between;
      if (v !== undefined && v !== null) out += guarded(d, () => `${v}`);
    }
  },
  chunks(size) {
    object(this);
    const n = sizeOf(this, size);
    return helper(direct(this), (d) => (function* () {
      let chunk = [];
      yield* each(d, function* (v) { chunk.push(v); if (chunk.length === n) { const full = chunk; chunk = []; yield full; } });
      if (chunk.length > 0) yield chunk;
    })());
  },
  windows(size, undersized = undefined) {
    object(this);
    const n = sizeOf(this, size);
    if (undersized !== undefined && undersized !== "only-full" && undersized !== "allow-partial") refuse(this, new TypeError(`${show(undersized)} is not "only-full" or "allow-partial"`));
    return helper(direct(this), (d) => (function* () {
      const window = [];
      let is_full = false;
      yield* each(d, function* (v) { if (window.length === n) window.shift(); window.push(v); if (window.length === n) { is_full = true; yield window.slice(); } });
      if (!is_full && window.length > 0 && undersized === "allow-partial") yield window;
    })());
  },
});
function Iterator() { if (new.target === undefined || new.target === Iterator) throw new TypeError("Abstract class Iterator not directly constructable"); return create(new.target.prototype); }
defineProperty(Iterator, "prototype", { value: iteratorProto, writable: false, enumerable: false, configurable: false });
const WrapProto = create(iteratorProto);
let wrapped;
def(WrapProto, {
  next() { const d = wrapped.get(this); return call(d.next, d.iterator); },
  return() { const { iterator } = wrapped.get(this); const f = iterator.return; return f === undefined ? { value: undefined, done: true } : call(f, iterator); },
});
def(Iterator, {
  from(o) {
    if (!isObject(o) && typeof o !== "string") throw new TypeError(`${show(o)} is not an object`);
    const method = o[ITERATOR];
    const it = method === undefined || method === null ? o : call(method, o);
    const d = direct(it);
    if (iteratorProto.isPrototypeOf(it)) return it;
    const w = create(WrapProto);
    wrapped.set(w, d);
    return w;
  },
});
// Assigning to `it.constructor` on an iterator must not change the prototype, by the standard.
const weird = (key, value) => defineProperty(iteratorProto, key, {
  get() { return value; },
  set(v) { if (!isObject(this)) throw new TypeError("not an object"); if (this === iteratorProto) throw new TypeError("Cannot assign to this property"); if (Object.hasOwn(this, key)) this[key] = v; else defineProperty(this, key, { value: v, writable: true, enumerable: true, configurable: true }); },
  enumerable: false, configurable: true,
});
weird("constructor", Iterator);
weird(Symbol.toStringTag, "Iterator");
expose({ Iterator });

// Generators

const generatorProto = host.setProto("generator"), asyncGeneratorProto = host.setProto("asyncGenerator");
def(generatorProto, { return(value) { return host.generatorReturn(this, value); }, throw(error) { return host.generatorThrow(this, error); } });
tag(generatorProto, "Generator");
const asyncIteratorProto = def(create(Object.prototype), { [ASYNC_ITERATOR]() { return this; } });
setPrototypeOf(asyncGeneratorProto, asyncIteratorProto);
def(asyncGeneratorProto, { return(value) { return host.generatorReturn(this, value); }, throw(error) { return host.generatorThrow(this, error); } });
tag(asyncGeneratorProto, "AsyncGenerator");

const AsyncFromSync = class {
  #iterator; #next;
  constructor(iterator) { this.#iterator = iterator; this.#next = iterator.next; }
  #pass(r, isOpen) {
    if (!isObject(r)) throw new TypeError(`Iterator result ${show(r)} is not an object`);
    const done = !!r.done;
    return NativePromise.resolve(r.value).then((value) => ({ value, done }), (e) => { if (!done && isOpen) closeQuietly(this.#iterator); throw e; });
  }
  async next(...v) { return this.#pass(call(this.#next, this.#iterator, ...v), true); }
  async return(...v) { const f = this.#iterator.return; if (f === undefined || f === null) return { value: v[0], done: true }; return this.#pass(call(f, this.#iterator, ...v), false); }
  async throw(...v) { const f = this.#iterator.throw; if (f === undefined || f === null) { closeQuietly(this.#iterator); throw new TypeError("The iterator does not provide a 'throw' method"); } return this.#pass(call(f, this.#iterator, ...v), true); }
};
host.setHook("asyncFromSync", (value) => {
  const method = value === undefined || value === null ? undefined : value[ITERATOR];
  if (typeof method !== "function") throw new TypeError(`${show(value)} is not async iterable`);
  const iterator = call(method, value);
  if (!isObject(iterator)) throw new TypeError("Result of the Symbol.iterator method is not an object");
  return new AsyncFromSync(iterator);
});

// Array

const newArray = (n) => { if (n > 4294967295) throw new RangeError("Invalid array length"); return new NativeArray(n); };
const arrayLike = (o, n) => {
  if (!isArray(o)) return newArray(n);
  let C = o.constructor;
  if (C === NativeArray) return newArray(n);
  if (isObject(C)) { C = C[SPECIES]; if (C === null) C = undefined; }
  if (C === undefined) return newArray(n);
  if (!isConstructor(C)) throw new TypeError("object.constructor[Symbol.species] is not a constructor");
  return new C(n);
};
/** An array nobody has seen yet: its elements can simply be set. Asked once, not for each element. */
const isFresh = (o) => isArray(o) && getPrototypeOf(o) === NativeArray.prototype;
const put = (o, i, value) => {
  if (isFresh(o)) { o[i] = value; return; }
  defineProperty(o, i, { value, writable: true, enumerable: true, configurable: true });
};
const drop = (o, i) => { if (!Reflect.deleteProperty(o, i)) throw new TypeError(`Cannot delete property '${String(i)}' of ${show(o)}`); };

/** Sorts in place, equal ones stay in order. */
const mergeSort = host.mergeSort = (list, order) => {
  const n = list.length, starts = [];
  // Most lists are partly in order already. Find the runs that are, and make short ones longer.
  for (let from = 0; from < n; ) {
    let to = from + 1;
    if (to < n && order(list[from], list[to]) > 0) {
      do to++; while (to < n && order(list[to - 1], list[to]) > 0);
      for (let i = from, j = to - 1; i < j; i++, j--) { const v = list[i]; list[i] = list[j]; list[j] = v; }
    } else while (to < n && !(order(list[to - 1], list[to]) > 0)) to++;
    for (const end = min(from + 8, n); to < end; to++) {
      const v = list[to];
      let j = to - 1;
      while (j >= from && order(list[j], v) > 0) { list[j + 1] = list[j]; j--; }
      list[j + 1] = v;
    }
    starts.push(from);
    from = to;
  }
  let a = list, b = starts.length > 1 ? list.slice() : list;
  // Then merge neighbours until one is left.
  for (let count = starts.length; count > 1; count = (count + 1) >> 1) {
    for (let r = 0; r < count; r += 2) {
      const from = starts[r], mid = r + 1 < count ? starts[r + 1] : n, to = r + 2 < count ? starts[r + 2] : n;
      let i = from, j = mid, k = from;
      while (i < mid && j < to) b[k++] = order(a[i], a[j]) > 0 ? a[j++] : a[i++];
      while (i < mid) b[k++] = a[i++];
      while (j < to) b[k++] = a[j++];
      starts[r >> 1] = from;
    }
    const t = a; a = b; b = t;
  }
  if (a !== list) for (let i = 0; i < n; i++) list[i] = a[i];
  return list;
};
const sortValues = (values, order) => {
  const some = [];
  let missing = 0;
  for (let i = 0; i < values.length; i++) if (values[i] === undefined) missing++; else some.push(values[i]);
  const sorted = order === undefined ? host.sortTexts(some) : mergeSort(some, order);
  while (missing-- > 0) sorted.push(undefined);
  return sorted;
};
const checkOrder = (order) => { if (order !== undefined && typeof order !== "function") throw new TypeError("The comparison function must be either a function or undefined"); };

const flattenInto = (out, at, o, length, depth) => {
  for (let i = 0; i < length; i++) {
    if (!(i in o)) continue;
    const v = o[i];
    if (depth > 0 && isArray(v)) at = flattenInto(out, at, v, toLength(v.length), depth - 1);
    else put(out, at++, v);
  }
  return at;
};

const proto = NativeArray.prototype;
def(proto, {
  at(i) { const o = toObject(this), n = toLength(o.length); i = toInteger(i); return o[i < 0 ? n + i : i]; },
  forEach(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = 0; i < n; i++) if (i in o) call(f, self, o[i], i, o); },
  map(f, self = undefined) {
    const o = toObject(this), n = toLength(o.length); need(f);
    const out = arrayLike(o, n), fresh = isFresh(out);
    for (let i = 0; i < n; i++) if (i in o) { const v = call(f, self, o[i], i, o); if (fresh) out[i] = v; else put(out, i, v); }
    return out;
  },
  filter(f, self = undefined) {
    const o = toObject(this), n = toLength(o.length); need(f);
    const out = arrayLike(o, 0), fresh = isFresh(out);
    let k = 0;
    for (let i = 0; i < n; i++) if (i in o) { const v = o[i]; if (call(f, self, v, i, o)) { if (fresh) out[k++] = v; else put(out, k++, v); } }
    return out;
  },
  some(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = 0; i < n; i++) if (i in o && call(f, self, o[i], i, o)) return true; return false; },
  every(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = 0; i < n; i++) if (i in o && !call(f, self, o[i], i, o)) return false; return true; },
  find(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = 0; i < n; i++) { const v = o[i]; if (call(f, self, v, i, o)) return v; } },
  findIndex(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = 0; i < n; i++) if (call(f, self, o[i], i, o)) return i; return -1; },
  findLast(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = n - 1; i >= 0; i--) { const v = o[i]; if (call(f, self, v, i, o)) return v; } },
  findLastIndex(f, self = undefined) { const o = toObject(this), n = toLength(o.length); need(f); for (let i = n - 1; i >= 0; i--) if (call(f, self, o[i], i, o)) return i; return -1; },
  reduce(f, first = undefined) {
    const o = toObject(this), n = toLength(o.length); need(f);
    let i = 0, value = first;
    if (arguments.length < 2) { while (i < n && !(i in o)) i++; if (i >= n) throw new TypeError("Reduce of empty array with no initial value"); value = o[i++]; }
    for (; i < n; i++) if (i in o) value = f(value, o[i], i, o);
    return value;
  },
  reduceRight(f, first = undefined) {
    const o = toObject(this), n = toLength(o.length); need(f);
    let i = n - 1, value = first;
    if (arguments.length < 2) { while (i >= 0 && !(i in o)) i--; if (i < 0) throw new TypeError("Reduce of empty array with no initial value"); value = o[i--]; }
    for (; i >= 0; i--) if (i in o) value = f(value, o[i], i, o);
    return value;
  },
  sort(order) {
    checkOrder(order);
    const o = toObject(this), n = toLength(o.length), values = [];
    for (let i = 0; i < n; i++) if (i in o) values.push(o[i]);
    const sorted = sortValues(values, order), count = sorted.length;
    for (let i = 0; i < count; i++) o[i] = sorted[i];
    for (let i = count; i < n; i++) if (i in o) drop(o, i);
    return o;
  },
  flat() { const o = toObject(this), n = toLength(o.length), depth = arguments[0] === undefined ? 1 : toInteger(arguments[0]); const out = arrayLike(o, 0); flattenInto(out, 0, o, n, depth); return out; },
  flatMap(f, self = undefined) {
    const o = toObject(this), n = toLength(o.length); need(f);
    const out = arrayLike(o, 0);
    let at = 0;
    for (let i = 0; i < n; i++) if (i in o) { const v = call(f, self, o[i], i, o); if (isArray(v)) at = flattenInto(out, at, v, toLength(v.length), 0); else put(out, at++, v); }
    return out;
  },
  copyWithin(target, start) {
    const o = toObject(this), n = toLength(o.length);
    let to = place(target, n, 0), from = place(start, n, 0);
    const last = place(arguments[2], n, n);
    let count = min(last - from, n - to), step = 1;
    if (from < to && to < from + count) { step = -1; from += count - 1; to += count - 1; }
    for (; count > 0; count--, from += step, to += step) if (from in o) o[to] = o[from]; else drop(o, to);
    return o;
  },
  toReversed() { const o = toObject(this), n = toLength(o.length), out = newArray(n); for (let i = 0; i < n; i++) out[i] = o[n - 1 - i]; return out; },
  toSorted(order) { checkOrder(order); const o = toObject(this), n = toLength(o.length), out = newArray(n); for (let i = 0; i < n; i++) out[i] = o[i]; return sortValues(out, order); },
  toSpliced(start, count, ...items) {
    const o = toObject(this), n = toLength(o.length), from = place(start, n, 0);
    const skip = arguments.length === 0 ? 0 : arguments.length === 1 ? n - from : min(max(toInteger(count), 0), n - from);
    if (n + items.length - skip > LAST) throw new TypeError("Invalid array length");
    const out = newArray(n + items.length - skip);
    let k = 0;
    for (let i = 0; i < from; i++) out[k++] = o[i];
    for (let i = 0; i < items.length; i++) out[k++] = items[i];
    for (let i = from + skip; i < n; i++) out[k++] = o[i];
    return out;
  },
  with(index, value) {
    const o = toObject(this), n = toLength(o.length), i = toInteger(index), at = i < 0 ? n + i : i;
    if (at < 0 || at >= n) throw new RangeError("Invalid index : " + index);
    const out = newArray(n);
    for (let k = 0; k < n; k++) out[k] = k === at ? value : o[k];
    return out;
  },
  keys() { return new ArrayIterator(toObject(this), 1); },
  entries() { return new ArrayIterator(toObject(this), 2); },
  values,
  toLocaleString() { const o = toObject(this), n = toLength(o.length), out = []; for (let i = 0; i < n; i++) out.push(o[i] === undefined || o[i] === null ? "" : String(o[i].toLocaleString())); return out.join(","); },
  toString() { const o = toObject(this), f = o.join; return typeof f === "function" ? call(f, o) : call(Object.prototype.toString, o); },
});
defineProperty(proto, Symbol.unscopables, { value: Object.assign(create(null), { at: true, copyWithin: true, entries: true, fill: true, find: true, findIndex: true, findLast: true, findLastIndex: true, flat: true, flatMap: true, includes: true, keys: true, toReversed: true, toSorted: true, toSpliced: true, values: true }), writable: false, enumerable: false, configurable: true });
speciesGetter(NativeArray);

def(NativeArray, {
  of(...items) { const C = isConstructor(this) ? this : NativeArray; const out = new C(items.length); for (let i = 0; i < items.length; i++) put(out, i, items[i]); out.length = items.length; return out; },
  from(source, f = undefined, self = undefined) {
    const C = isConstructor(this) ? this : NativeArray;
    if (f !== undefined) need(f);
    const method = source[ITERATOR];
    if (method !== undefined && method !== null) {
      need(method);
      const out = new C(), fresh = C === NativeArray;
      let i = 0;
      for (const v of { [ITERATOR]: () => call(method, source) }) { const w = f === undefined ? v : call(f, self, v, i); if (fresh) out[i] = w; else put(out, i, w); i++; }
      out.length = i;
      return out;
    }
    const o = toObject(source), n = toLength(o.length), fresh = C === NativeArray, out = fresh ? newArray(n) : new C(n);
    for (let i = 0; i < n; i++) { const v = f === undefined ? o[i] : call(f, self, o[i], i); if (fresh) out[i] = v; else put(out, i, v); }
    out.length = n;
    return out;
  },
  async fromAsync(source, f = undefined, self = undefined) {
    const C = isConstructor(this) ? this : NativeArray;
    if (f !== undefined) need(f);
    let i = 0;
    if (source[ASYNC_ITERATOR] !== undefined || source[ITERATOR] !== undefined) {
      const out = new C();
      for await (const v of source) { put(out, i, f === undefined ? v : await call(f, self, v, i)); i++; }
      out.length = i;
      return out;
    }
    const o = toObject(source), n = toLength(o.length), out = new C(n);
    for (; i < n; i++) { const v = await o[i]; put(out, i, f === undefined ? v : await call(f, self, v, i)); }
    out.length = n;
    return out;
  },
});

// What the native methods hand over because `this` is not an ordinary array.
const hook = (name, f) => host.setHook("array." + name, f);
hook("push", function (...items) { const o = toObject(this); let n = toLength(o.length); if (n + items.length > LAST) throw new TypeError("Pushing elements past the maximum array length"); for (const v of items) o[n++] = v; o.length = n; return n; });
hook("pop", function () { const o = toObject(this), n = toLength(o.length); if (n === 0) { o.length = 0; return undefined; } const v = o[n - 1]; drop(o, n - 1); o.length = n - 1; return v; });
hook("shift", function () {
  const o = toObject(this), n = toLength(o.length);
  if (n === 0) { o.length = 0; return undefined; }
  const first = o[0];
  for (let i = 1; i < n; i++) if (i in o) o[i - 1] = o[i]; else drop(o, i - 1);
  drop(o, n - 1); o.length = n - 1;
  return first;
});
hook("unshift", function (...items) {
  const o = toObject(this), n = toLength(o.length), k = items.length;
  if (k > 0) {
    if (n + k > LAST) throw new TypeError("Invalid array length");
    for (let i = n - 1; i >= 0; i--) if (i in o) o[i + k] = o[i]; else drop(o, i + k);
    for (let i = 0; i < k; i++) o[i] = items[i];
  }
  o.length = n + k;
  return n + k;
});
hook("slice", function (start, end) {
  const o = toObject(this), n = toLength(o.length), from = place(start, n, 0), to = place(end, n, n);
  const out = arrayLike(o, max(to - from, 0));
  let k = 0;
  for (let i = from; i < to; i++, k++) if (i in o) put(out, k, o[i]);
  out.length = k;
  return out;
});
hook("splice", function (start, count, ...items) {
  const o = toObject(this), n = toLength(o.length), from = place(start, n, 0), k = items.length;
  const skip = arguments.length === 0 ? 0 : arguments.length === 1 ? n - from : min(max(toInteger(count), 0), n - from);
  if (n + k - skip > LAST) throw new TypeError("Invalid array length");
  const out = arrayLike(o, skip);
  for (let i = 0; i < skip; i++) if (from + i in o) put(out, i, o[from + i]);
  out.length = skip;
  if (k < skip) { for (let i = from; i < n - skip; i++) if (i + skip in o) o[i + k] = o[i + skip]; else drop(o, i + k); for (let i = n; i > n - skip + k; i--) drop(o, i - 1); }
  else if (k > skip) for (let i = n - skip; i > from; i--) if (i + skip - 1 in o) o[i + k - 1] = o[i + skip - 1]; else drop(o, i + k - 1);
  for (let i = 0; i < k; i++) o[from + i] = items[i];
  o.length = n - skip + k;
  return out;
});
hook("concat", function (...items) {
  const o = toObject(this), out = arrayLike(o, 0);
  let k = 0;
  for (const v of [o, ...items]) {
    const wish = isObject(v) ? v[Symbol.isConcatSpreadable] : false;
    if (isObject(v) && (wish === undefined ? isArray(v) : wish)) { const n = toLength(v.length); if (k + n > LAST) throw new TypeError("Invalid array length"); for (let i = 0; i < n; i++, k++) if (i in v) put(out, k, v[i]); }
    else put(out, k++, v);
  }
  out.length = k;
  return out;
});
const joining = new Set();
hook("join", function (by) {
  const o = toObject(this), n = toLength(o.length);
  by = by === undefined ? "," : `${by}`;
  if (joining.has(o)) return "";
  joining.add(o);
  try { let out = ""; for (let i = 0; i < n; i++) { if (i > 0) out += by; const v = o[i]; if (v !== undefined && v !== null) out += `${v}`; } return out; } finally { joining.delete(o); }
});
hook("reverse", function () {
  const o = toObject(this), n = toLength(o.length);
  for (let i = 0, j = n - 1; i < j; i++, j--) { const a = i in o, x = a ? o[i] : undefined, b = j in o, y = b ? o[j] : undefined; if (b) o[i] = y; else if (a) drop(o, i); if (a) o[j] = x; else if (b) drop(o, j); }
  return o;
});
hook("indexOf", function (v, start) { const o = toObject(this), n = toLength(o.length); if (n === 0) return -1; for (let i = place(start, n, 0); i < n; i++) if (i in o && o[i] === v) return i; return -1; });
hook("lastIndexOf", function (v, start) { const o = toObject(this), n = toLength(o.length); if (n === 0) return -1; let i = arguments.length > 1 ? toInteger(start) : n - 1; i = i < 0 ? n + i : min(i, n - 1); for (; i >= 0; i--) if (i in o && o[i] === v) return i; return -1; });
hook("includes", function (v, start) { const o = toObject(this), n = toLength(o.length); if (n === 0) return false; for (let i = place(start, n, 0); i < n; i++) { const x = o[i]; if (x === v || (x !== x && v !== v)) return true; } return false; });
hook("fill", function (v, start, end) { const o = toObject(this), n = toLength(o.length), from = place(start, n, 0), to = place(end, n, n); for (let i = from; i < to; i++) o[i] = v; return o; });

// Object and Function

const defineAll = (o, properties) => {
  properties = toObject(properties);
  const list = [];
  for (const key of ownKeys(properties)) { const d = getOwnPropertyDescriptor(properties, key); if (d !== undefined && d.enumerable) list.push([key, properties[key]]); }
  for (const [key, d] of list) defineProperty(o, key, d);
  return o;
};
def(Object, {
  create(proto, properties) { const o = create(proto); return properties === undefined ? o : defineAll(o, properties); },
  defineProperties(o, properties) { if (!isObject(o)) throw new TypeError("Object.defineProperties called on non-object"); return defineAll(o, properties); },
  getOwnPropertyDescriptors(o) { o = toObject(o); const out = {}; for (const key of ownKeys(o)) { const d = getOwnPropertyDescriptor(o, key); if (d !== undefined) defineProperty(out, key, { value: d, writable: true, enumerable: true, configurable: true }); } return out; },
  fromEntries(entries) {
    if (entries === undefined || entries === null) throw new TypeError(`${entries} is not iterable`);
    const out = {};
    for (const e of entries) { if (!isObject(e)) throw new TypeError(`Iterator value ${show(e)} is not an entry object`); const k = e[0], v = e[1]; defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true }); }
    return out;
  },
  groupBy(items, f) {
    if (items === undefined || items === null) throw new TypeError(`${items} is not iterable`);
    need(f);
    const out = create(null);
    let i = 0;
    for (const v of items) { const k = f(v, i++), key = typeof k === "symbol" ? k : `${k}`; if (key in out) out[key].push(v); else out[key] = [v]; }
    return out;
  },
});
const own = (o, key) => { do { const d = getOwnPropertyDescriptor(o, key); if (d) return d; o = getPrototypeOf(o); } while (o); };
def(Object.prototype, {
  toLocaleString() { return this.toString(); },
  __defineGetter__(key, get) { defineProperty(toObject(this), key, { get: need(get), enumerable: true, configurable: true }); },
  __defineSetter__(key, set) { defineProperty(toObject(this), key, { set: need(set), enumerable: true, configurable: true }); },
  __lookupGetter__(key) { return own(toObject(this), key)?.get; },
  __lookupSetter__(key) { return own(toObject(this), key)?.set; },
  get __proto__() { return getPrototypeOf(this); },
  set __proto__(proto) { if (this === undefined || this === null) throw new TypeError("Object.prototype.__proto__ called on null or undefined"); if (isObject(this) && (isObject(proto) || proto === null)) setPrototypeOf(this, proto); },
});
host.setHook("setProto", getOwnPropertyDescriptor(Object.prototype, "__proto__").set); // machine code knows what it does
def(Reflect, { getPrototypeOf(o) { if (!isObject(o)) throw new TypeError("Reflect.getPrototypeOf called on non-object"); return getPrototypeOf(o); }, isExtensible(o) { if (!isObject(o)) throw new TypeError("Reflect.isExtensible called on non-object"); return Object.isExtensible(o); }, getOwnPropertyDescriptor(o, key) { if (!isObject(o)) throw new TypeError("Reflect.getOwnPropertyDescriptor called on non-object"); return getOwnPropertyDescriptor(o, key); } });
tag(Reflect, "Reflect"); tag(Math, "Math"); tag(JSON, "JSON");

const poison = { get() { throw new TypeError("'caller', 'callee', and 'arguments' properties may not be accessed on strict mode functions"); } }.get;
for (const key of ["caller", "arguments"]) defineProperty(Function.prototype, key, { get: poison, set: poison, enumerable: false, configurable: true });
// The constructors of the other kinds of functions, reachable only through their functions.
const kinds = [[function* () {}, "GeneratorFunction", "function*", generatorProto], [async function () {}, "AsyncFunction", "async function", null], [async function* () {}, "AsyncGeneratorFunction", "async function*", asyncGeneratorProto]];
for (const [sample, name, words, instances] of kinds) {
  const proto = getPrototypeOf(sample);
  const C = { [name]: function (...args) { const body = args.length ? args.pop() : ""; return (0, eval)(`(${words} anonymous(${args.join(",")}\n) {\n${body}\n})`); } }[name];
  setPrototypeOf(C, Function);
  defineProperty(C, "prototype", { value: proto, writable: false, enumerable: false, configurable: false });
  defineProperty(C, "length", { value: 1, writable: false, enumerable: false, configurable: true });
  defineProperty(proto, "constructor", { value: C, writable: false, enumerable: false, configurable: true });
  tag(proto, name);
  if (instances !== null) { defineProperty(proto, "prototype", { value: instances, writable: false, enumerable: false, configurable: true }); defineProperty(instances, "constructor", { value: proto, writable: false, enumerable: false, configurable: true }); }
}

// Numbers

constant(Number, { MAX_SAFE_INTEGER: LAST, MIN_SAFE_INTEGER: -LAST, MAX_VALUE: 1.7976931348623157e308, MIN_VALUE: 5e-324, EPSILON: 2 ** -52, POSITIVE_INFINITY: Infinity, NEGATIVE_INFINITY: -Infinity, NaN });
constant(Math, { E: 2.718281828459045, LN10: 2.302585092994046, LN2: 0.6931471805599453, LOG10E: 0.4342944819032518, LOG2E: 1.4426950408889634, PI: 3.141592653589793, SQRT1_2: 0.7071067811865476, SQRT2: 1.4142135623730951 });
def(Number, {
  isFinite(n) { return typeof n === "number" && n - n === 0; }, isNaN(n) { return typeof n === "number" && n !== n; },
  isInteger(n) { return typeof n === "number" && n - n === 0 && floor(n) === n; },
  isSafeInteger(n) { return typeof n === "number" && n - n === 0 && floor(n) === n && Math.abs(n) <= LAST; },
  parseInt, parseFloat,
});

// Errors

const errorProto = Error.prototype;
for (const E of [Error, TypeError, RangeError, SyntaxError, ReferenceError, URIError, EvalError]) {
  const name = E.name;
  defineProperty(E.prototype, "name", { value: name, writable: true, enumerable: false, configurable: true });
  defineProperty(E.prototype, "message", { value: "", writable: true, enumerable: false, configurable: true });
  if (E !== Error) setPrototypeOf(E, Error);
}
def(errorProto, { toString() {
  if (!isObject(this)) throw new TypeError("Error.prototype.toString requires that 'this' be a JSReceiver");
  const name = this.name === undefined ? "Error" : String(this.name), message = this.message === undefined ? "" : String(this.message);
  return name === "" ? message : message === "" ? name : `${name}: ${message}`;
} });
def(Error, { captureStackTrace(o) { const at = new Error().stack; let head; try { head = `${call(errorProto.toString, o)}`; } catch { head = "Error"; } defineProperty(o, "stack", { value: head + at.slice(at.indexOf("\n") < 0 ? at.length : at.indexOf("\n")), writable: true, enumerable: false, configurable: true }); }, isError(e) { return host.isClass(e, "Error"); } });
Error.stackTraceLimit = 10;
function AggregateError(errors, message) {
  const made = message === undefined ? new Error() : new Error(message, arguments[2]);
  setPrototypeOf(made, new.target === undefined ? AggregateError.prototype : new.target.prototype ?? AggregateError.prototype);
  defineProperty(made, "errors", { value: [...errors], writable: true, enumerable: false, configurable: true });
  return made;
}
setPrototypeOf(AggregateError, Error);
defineProperty(AggregateError, "prototype", { value: create(errorProto), writable: false });
def(AggregateError.prototype, { constructor: AggregateError, name: "AggregateError", message: "" });
expose({ AggregateError });

// Promises

const isPromise = (p) => host.isClass(p, "Promise");
/** A promise of class `C` and the functions that settle it. */
const capability = (C) => {
  if (C === NativePromise) { let resolve, reject; const promise = new NativePromise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
  if (!isConstructor(C)) throw new TypeError(`${show(C)} is not a constructor`);
  let resolve, reject;
  const promise = new C((a, b) => { if (resolve !== undefined || reject !== undefined) throw new TypeError("Promise executor has already been invoked with non-undefined arguments"); resolve = a; reject = b; });
  need(resolve); need(reject);
  return { promise, resolve, reject };
};
const resolveWith = (C, value) => {
  if (C === NativePromise) return host.promiseResolve(value);
  if (isPromise(value) && value.constructor === C) return value;
  const c = capability(C);
  c.resolve(value);
  return c.promise;
};
def(NativePromise.prototype, {
  then(done, failed) {
    if (!isPromise(this)) throw new TypeError(`Method Promise.prototype.then called on incompatible receiver ${show(this)}`);
    const C = this.constructor === NativePromise ? NativePromise : speciesOf(this, NativePromise);
    if (C === NativePromise) return host.promiseThen(this, done, failed);
    const c = capability(C);
    const run = (f, other) => typeof f === "function" ? (v) => { let r; try { r = f(v); } catch (e) { c.reject(e); return; } c.resolve(r); } : other;
    host.promiseThen(this, run(done, c.resolve), run(failed, c.reject));
    return c.promise;
  },
  catch(failed) { return this.then(undefined, failed); },
  finally(f) {
    if (!isObject(this)) throw new TypeError("Promise.prototype.finally called on a non-object");
    const C = speciesOf(this, NativePromise);
    if (typeof f !== "function") return this.then(f, f);
    return this.then((v) => resolveWith(C, f()).then(() => v), (e) => resolveWith(C, f()).then(() => { throw e; }));
  },
});
tag(NativePromise.prototype, "Promise");
speciesGetter(NativePromise);
/** What `all`, `any` and `allSettled` share: wait for each, collect, finish when none is left. */
const gather = (C, items, body) => {
  const c = capability(C);
  try {
    const resolve = need(C.resolve), values = [];
    let left = 1, i = 0;
    const finish = () => { if (--left === 0) body.end(c, values); };
    for (const item of items) {
      const at = i++;
      values.push(undefined);
      left++;
      const once = (g) => { let used = false; return (v) => { if (used) return; used = true; values[at] = g(v); finish(); }; };
      const [done, failed] = body.each(c, once);
      call(resolve, C, item).then(done, failed);
    }
    finish();
  } catch (e) { c.reject(e); }
  return c.promise;
};
def(NativePromise, {
  resolve(value) { if (!isObject(this)) throw new TypeError("PromiseResolve called on non-object"); return resolveWith(this, value); },
  reject(error) { if (this === NativePromise) return host.promiseReject(error); const c = capability(this); c.reject(error); return c.promise; },
  all(items) { return gather(this, items, { each: (c, once) => [once((v) => v), c.reject], end: (c, values) => c.resolve(values) }); },
  allSettled(items) { return gather(this, items, { each: (c, once) => { let used = false; const f = once((x) => x); const g = (make) => (v) => { if (used) return; used = true; f(make(v)); }; return [g((value) => ({ status: "fulfilled", value })), g((reason) => ({ status: "rejected", reason }))]; }, end: (c, values) => c.resolve(values) }); },
  any(items) { return gather(this, items, { each: (c, once) => [c.resolve, once((e) => e)], end: (c, errors) => c.reject(new AggregateError(errors, "All promises were rejected")) }); },
  race(items) { const c = capability(this); try { const resolve = need(this.resolve); for (const item of items) call(resolve, this, item).then(c.resolve, c.reject); } catch (e) { c.reject(e); } return c.promise; },
  withResolvers() { const c = capability(this); return { promise: c.promise, resolve: c.resolve, reject: c.reject }; },
  try(f, ...args) { const c = capability(this); try { c.resolve(f(...args)); } catch (e) { c.reject(e); } return c.promise; },
});

// Weak collections keep the value on the key, under a name only they know.

const weakClass = (name, methods) => {
  const C = class {
    #key = host.weakKey();
    constructor(items = undefined) {
      if (items === undefined || items === null) return;
      const add = need(name === "WeakMap" ? this.set : this.add);
      for (const item of items) if (name === "WeakMap") { if (!isObject(item)) throw new TypeError(`Iterator value ${show(item)} is not an entry object`); call(add, this, item[0], item[1]); } else call(add, this, item);
    }
    static key(o) { return o.#key; }
  };
  const key = C.key;
  delete C.key;
  defineProperty(C, "name", { value: name, configurable: true });
  defineProperty(C, "length", { value: 0, configurable: true });
  def(C.prototype, methods(key));
  tag(C.prototype, name);
  return C;
};
const canBeWeak = (k, what) => { if (!isObject(k)) throw new TypeError(`Invalid value used ${what}`); };
const WeakMap = weakClass("WeakMap", (key) => ({
  get(k) { return host.weakGet(k, key(this)); }, has(k) { return host.weakHas(k, key(this)); }, delete(k) { return host.weakDelete(k, key(this)); },
  set(k, v) { const id = key(this); canBeWeak(k, "as weak map key"); host.weakSet(k, id, v); return this; },
}));
const WeakSet = weakClass("WeakSet", (key) => ({
  has(k) { return host.weakHas(k, key(this)); }, delete(k) { return host.weakDelete(k, key(this)); },
  add(k) { const id = key(this); canBeWeak(k, "in weak set"); host.weakSet(k, id, true); return this; },
}));
// These hold their target for good: a script cannot tell, it only costs memory.
class WeakRef { #target; constructor(target) { canBeWeak(target, "as WeakRef target"); this.#target = target; } deref() { return this.#target; } }
tag(WeakRef.prototype, "WeakRef");
class FinalizationRegistry { constructor(f) { need(f); } register(target) { canBeWeak(target, "for FinalizationRegistry"); } unregister() { return false; } }
tag(FinalizationRegistry.prototype, "FinalizationRegistry");
expose({ WeakMap, WeakSet, WeakRef, FinalizationRegistry });
helperState = new WeakMap(); wrapped = new WeakMap();

// JSON.parse with a second argument

const parseJson = JSON.parse;

/** Whether `value` is still what was read from the text `written`. */
const isAsWritten = (value, written) => typeof value === "string" && value.length + 2 === written.length ? `"${value}"` === written : typeof value === "number" ? value === value && is(+written, value) : is(parseJson(written), value);

/** `written` comes from `JsonReader`: a text, or a list of an object and the same for what is in it. */
const revive = (holder, key, f, written) => {
  const value = holder[key];
  if (isObject(value)) {
    // Nothing is known about an object that a function put here, or about what it added.
    const inside = typeof written === "object" && written[0] === value ? written[1] : undefined, known = inside === undefined ? 0 : isArray(inside) ? inside.length : Infinity;
    const set = (k, i) => { const v = revive(value, k, f, i < known ? inside[k] : undefined); if (v === undefined) Reflect.deleteProperty(value, k); else Reflect.defineProperty(value, k, { value: v, writable: true, enumerable: true, configurable: true }); };
    if (isArray(value)) { const n = toLength(value.length); for (let i = 0; i < n; i++) set(String(i), i); } else for (const k of Object.keys(value)) set(k, 0);
    return call(f, holder, key, value, {});
  }
  return call(f, holder, key, value, typeof written === "string" && isAsWritten(value, written) ? { source: written } : {});
};
host.setHook("json.revive", (value, f, written) => revive({ "": value }, "", f, written));

defineProperty(window, "globalThis", { value: window, writable: true, enumerable: false, configurable: true });
})
