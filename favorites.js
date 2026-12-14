async function loadFavorites(container) {
    const pinnedItems = Array.from(container.querySelectorAll('[data-pinned="true"]'));
    const loadedIds = new Set();
    const cachedArt = new Map(Array.from(container.querySelectorAll("[data-id]"),
        item => [Number(item.dataset.id), item.querySelector("img").src]));
    if (!cachedArt.size) container.textContent = "Loading anime favorites…";
    try {
        const list = document.createElement("ul");
        list.className = "favorite-list";
        const reviews = JSON.parse(container.dataset.reviews);
        const template = document.getElementById("favorite-entry");
        let page = 1;
        let hasNextPage;
        do {
            const response = await fetch("https://graphql.anilist.co", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: `query ($user: String!, $page: Int!) {
                        User(name: $user) {
                            favourites { anime(page: $page) {
                                pageInfo { hasNextPage }
                                nodes { id title { english romaji } trailer { id site thumbnail } coverImage { large } }
                            } }
                        }
                    }`,
                    variables: { user: container.dataset.user, page }
                })
            });
            if (!response.ok) throw new Error("AniList unavailable");
            const result = await response.json();
            const anime = result.data.User.favourites.anime;
            for (const media of anime.nodes) {
                loadedIds.add(Number(media.id));
                const item = template.content.firstElementChild.cloneNode(true);
                const link = item.querySelector(".favorite-title");
                link.href = "https://anilist.co/anime/" + media.id;
                link.textContent = media.title.english || media.title.romaji;
                const art = item.querySelector(".favorite-art");
                const trailer = media.trailer;
                const preview = trailer?.site === "youtube"
                    ? "https://i.ytimg.com/vi/" + encodeURIComponent(trailer.id) + "/mqdefault.jpg"
                    : trailer?.thumbnail;
                const src = cachedArt.get(media.id) || preview || media.coverImage?.large;
                if (src) {
                    art.addEventListener("error", function useCover() {
                        const cover = media.coverImage?.large;
                        if (cover && art.src !== cover) {
                            art.src = cover;
                        } else {
                            art.remove();
                        }
                    });
                    art.src = src;
                } else {
                    art.remove();
                }
                item.querySelector(".favorite-review").textContent =
                    reviews[media.id]?.trim() || "Review coming soon.";
                list.append(item);
            }
            hasNextPage = anime.pageInfo.hasNextPage;
            page++;
        } while (hasNextPage);
        for (const item of pinnedItems) {
            if (!loadedIds.has(Number(item.dataset.id))) list.append(item);
        }
        container.replaceChildren(list.children.length ? list : "No favorite anime yet.");
    } catch {
        if (cachedArt.size) return;
        container.textContent = "Could not load favorites. Use the link above to view them on AniList.";
    }
}
loadFavorites(document.getElementById("favorites"));
