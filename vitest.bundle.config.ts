import { defineConfig } from "vitest/config";

// `npm run test:bundle`: the one test that loads the built main.js (src/__tests__/bundle.smoke.ts, whose header says why it is apart). Run it after
// `npm run build`. vitest.config.ts, the config of `npm test`, does not pick it up: it only takes the files named *.test.*.
export default defineConfig({
	test: {
		include: ["src/__tests__/bundle.smoke.ts"],
		setupFiles: ["./vitest.setup.ts"],
	},
});
