import { SessionClosedError } from "./session-errors";
import type { WorldBinding } from "./world-binding";

/** Guard a host's port tree without changing synchronous methods into promises.
 * Returned data is detached output, not another live port. Only the root close()
 * is exempt so an expired owner can always release its resources. */
export function guardWorldPort<T extends object>(world: WorldBinding, port: T): T {
	const generation = world.generation;
	const proxies = new WeakMap<object, object>();
	function check(): void {
		world.assertOpen();
		if (generation !== world.generation) throw new SessionClosedError("World generation changed; reconnect required");
	}
	function wrap(value: object): object {
		const previous = proxies.get(value);
		if (previous) return previous;
		const methods = new Map<PropertyKey, unknown>();
		const proxy: object = new Proxy(Object.create(Object.getPrototypeOf(value)), {
			get(_facade, key) {
				const target = value;
				if (target === port && key === "close") {
					const close = Reflect.get(target, key, target);
					if (typeof close === "function") return close.bind(target);
				}
				check();
				const member = Reflect.get(target, key, target);
				if (typeof member === "function") {
					if (!methods.has(key)) methods.set(key, (...args: unknown[]) => {
						check();
						const result = member.apply(target, args);
						if (result && typeof result.then === "function") return world.run(async () => {
							const resolved = await result; check(); return resolved;
						});
						check();
						return result;
					});
					return methods.get(key);
				}
				return member && typeof member === "object" ? wrap(member) : member;
			},
			has(_facade, key) { check(); return key in value; },
			ownKeys() { check(); return Reflect.ownKeys(value); },
			getOwnPropertyDescriptor(_facade, key) {
				check();
				const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
				return descriptor && { configurable: true, enumerable: descriptor.enumerable, get: () => Reflect.get(proxy, key) };
			},
			set(_facade, key, member) { check(); return Reflect.set(value, key, member, value); },
		});
		proxies.set(value, proxy);
		return proxy;
	}
	return wrap(port) as T;
}
