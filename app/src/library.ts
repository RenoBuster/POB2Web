// Builds are kept in the browser (IndexedDB). The server only holds working copies.

export interface SavedBuild {
	/** Stable id of the build in this browser. */
	key: string;
	name: string;
	className: string;
	ascendClassName: string;
	level: number;
	mainSkill?: string;
	updated: number;
	/** The server session currently holding this build, if any. */
	sessionId?: string;
	xml: string;
}

const DB_NAME = "pob2-web";
const STORE = "builds";

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = work(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

export const library = {
	list: async (): Promise<SavedBuild[]> => (await run<SavedBuild[]>("readonly", (store) => store.getAll())).sort((a, b) => b.updated - a.updated),
	get: (key: string) => run<SavedBuild | undefined>("readonly", (store) => store.get(key)),
	put: (build: SavedBuild) => run("readwrite", (store) => store.put(build)),
	remove: (key: string) => run("readwrite", (store) => store.delete(key)),
	findBySession: async (sessionId: string) => (await library.list()).find((build) => build.sessionId === sessionId),
};

export function newBuildKey(): string {
	// crypto.randomUUID only exists on https pages; this works on a plain http address too.
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
