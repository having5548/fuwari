import { getCollection } from "astro:content";

export async function getSortedDiaries() {
	const diaries = await getCollection("diary", ({ data }) => {
		return import.meta.env.PROD ? data.draft !== true : true;
	});

	return diaries.sort((a, b) => {
		return (
			new Date(b.data.published).getTime() -
			new Date(a.data.published).getTime()
		);
	});
}
