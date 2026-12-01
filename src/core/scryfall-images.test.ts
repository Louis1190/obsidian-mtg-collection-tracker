import { describe, expect, it } from "vitest";
import { artworkUrl, hasDistinctArtCrop } from "./card-model";
import { neighborImageUrls } from "./neighbor-prefetch";
import { pickCoverImage, pickDeckCoverImage, resolveCoverImage, resolveDeckCoverImage } from "./price";
import { currentPictureUrl, pictureUrls, savedPictureUris } from "./scryfall-images";

const HOST = "https://cards.scryfall.io";
// The shape of a real address (checked on 2026-11-30 on 2630 pictures of 13 kinds of cards: the replacement is always the
// other folder, `.webp` instead of `.jpg`, and the same version stamp).
const path = "front/7/6/7673784e-db4b-43a1-8d55-1bb9fc1e284f";
const old = (folder: string) => `${HOST}/${folder}/${path}.jpg?1783903008`;
const webp = (folder: string) => `${HOST}/${folder}/${path}.webp?1783903008`;

describe("currentPictureUrl", () => {
	it("turns each retired address into its replacement, keeping the version stamp", () => {
		expect(currentPictureUrl(old("art_crop"))).toBe(webp("art"));
		expect(currentPictureUrl(old("small"))).toBe(webp("thumb"));
		expect(currentPictureUrl(old("large"))).toBe(webp("display"));
		expect(currentPictureUrl(old("border_crop"))).toBe(webp("crop"));
		expect(currentPictureUrl(`${HOST}/art_crop/${path}.jpg`)).toBe(`${HOST}/art/${path}.webp`);
	});

	it("leaves the full JPEG, which stays, and its replacements", () => {
		for (const url of [old("normal"), webp("art"), webp("thumb"), webp("grid")]) expect(currentPictureUrl(url)).toBe(url);
		expect(currentPictureUrl(currentPictureUrl(old("art_crop")))).toBe(webp("art"));
	});

	it("touches nothing but Scryfall's picture server over https, in those folders", () => {
		for (const url of [
			"",
			`http://cards.scryfall.io/art_crop/${path}.jpg`,
			`https://cards.scryfall.io.example.com/art_crop/${path}.jpg`,
			`https://example.com/?u=${HOST}/art_crop/${path}.jpg`,
			`${HOST}/art_crop/${path}.png?1`,
			`${HOST}/art_crop/${path}.jpgx`,
			"http://127.0.0.1:8777/art_crop/a.jpg",
			"https://errors.scryfall.com/soon.jpg",
		])
			expect(currentPictureUrl(url)).toBe(url);
	});
});

describe("pictureUrls", () => {
	it("reads what Scryfall sends today (both sets of names): the new ones win", () => {
		const uris = { normal: old("normal"), jpeg: old("normal"), small: old("small"), thumb: webp("thumb"), art_crop: old("art_crop"), art: webp("art") };
		expect(pictureUrls(uris)).toEqual({ full: old("normal"), thumb: webp("thumb"), art: webp("art") });
	});

	it("reads what it will send from 2027 on", () => {
		expect(pictureUrls({ jpeg: old("normal"), thumb: webp("thumb"), art: webp("art") })).toEqual({ full: old("normal"), thumb: webp("thumb"), art: webp("art") });
		expect(pictureUrls({ grid: webp("grid") }).full).toBe(webp("grid"));
	});

	it("reads what the plugin saved earlier, with the retired addresses replaced", () => {
		expect(pictureUrls({ normal: old("normal"), small: old("small"), art_crop: old("art_crop") })).toEqual({ full: old("normal"), thumb: webp("thumb"), art: webp("art") });
	});

	it("never throws on what a damaged file could hold", () => {
		for (const uris of [undefined, null, "oops", 3, {}, { normal: 5, small: null, art_crop: {} }])
			expect(pictureUrls(uris as never)).toEqual(uris && typeof uris === "object" ? { full: undefined, thumb: undefined, art: undefined } : {});
	});

	it("saves them under the former names, which an older version reads, with no key for a missing one", () => {
		expect(savedPictureUris({ jpeg: old("normal"), thumb: webp("thumb"), art: webp("art"), grid: webp("grid") })).toEqual({ normal: old("normal"), small: webp("thumb"), art_crop: webp("art") });
		expect(savedPictureUris({ jpeg: "n" })).toStrictEqual({ normal: "n" });
		expect(savedPictureUris({})).toStrictEqual({});
	});
});

describe("an artwork address saved before the change is never shown as it is", () => {
	const card = { artCropUrl: old("art_crop"), imageUrl: old("normal"), name: "A", id: "i", scryfallId: "s" };
	const priced = { ...card, finish: "regular" as const, priceUsd: "1", priceUsdFoil: "", priceEur: "", priceEurFoil: "", priceUsdEtched: "", priceEurEtched: "", count: 1 };

	it("artworkUrl replaces it, and answers nothing for a card without one", () => {
		expect(artworkUrl(card)).toBe(webp("art"));
		expect(artworkUrl({})).toBe("");
	});

	it("the saved card is not changed, and still counts as having an artwork of its own", () => {
		artworkUrl(card);
		expect(card.artCropUrl).toBe(old("art_crop"));
		expect(hasDistinctArtCrop(card)).toBe(true);
	});

	it("every cover of a list or deck takes the replacement", () => {
		for (const cover of [
			pickCoverImage([priced], "usd"),
			pickCoverImage([priced, { ...priced, id: "j", priceUsd: "9" }], "usd"),
			resolveCoverImage([priced], "usd", "i"),
			pickDeckCoverImage([card]),
			resolveDeckCoverImage([card], "s"),
		])
			expect(cover).toBe(webp("art"));
	});

	it("a card with no artwork keeps its whole picture as cover", () => {
		expect(pickCoverImage([{ ...priced, artCropUrl: "" }], "usd")).toBe(old("normal"));
		expect(pickDeckCoverImage([{ ...card, artCropUrl: "" }])).toBe(old("normal"));
	});

	it("the pictures fetched ahead are the ones the window will show", () => {
		const urls = neighborImageUrls([card, { ...card, name: "B" }], 0, 1, () => []);
		expect(urls).toEqual([webp("art"), old("normal")]);
	});
});
