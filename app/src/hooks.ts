import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "./store";

/**
 * Read something from the engine and keep it current: the call is repeated whenever the
 * build's calculation revision changes.
 */
export function useEngine<T>(method: string, params: unknown = {}, enabled = true): { data: T | undefined; reload: () => void; loading: boolean } {
	const call = useApp((state) => state.call);
	const revision = useApp((state) => state.summary?.revision);
	const epoch = useApp((state) => state.epoch);
	const [data, setData] = useState<T | undefined>();
	const [loading, setLoading] = useState(false);
	const [tick, setTick] = useState(0);
	const key = JSON.stringify(params);

	useEffect(() => {
		if (!enabled) return;
		let alive = true;
		setLoading(true);
		call<T>(method, JSON.parse(key), { quiet: true })
			.then((result) => alive && setData(result))
			.catch(() => undefined)
			.finally(() => alive && setLoading(false));
		return () => {
			alive = false;
		};
	}, [method, key, revision, epoch, tick, enabled, call]);

	const reload = useCallback(() => setTick((value) => value + 1), []);
	return { data, reload, loading };
}

/** A value that follows its source after a pause, for search-as-you-type. */
export function useDebounced<T>(value: T, delay = 180): T {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(value), delay);
		return () => clearTimeout(timer);
	}, [value, delay]);
	return settled;
}

/** Close something when a click lands outside of it or Escape is pressed. */
export function useDismiss<T extends HTMLElement>(onDismiss: () => void) {
	const ref = useRef<T>(null);
	useEffect(() => {
		const onDown = (event: MouseEvent) => {
			if (ref.current && !ref.current.contains(event.target as Node)) onDismiss();
		};
		const onKey = (event: KeyboardEvent) => event.key === "Escape" && onDismiss();
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [onDismiss]);
	return ref;
}
