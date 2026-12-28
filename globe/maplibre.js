(() => {
    const container = document.querySelector("#footprint-globe");
    const places = JSON.parse(container.dataset.places);
    const markerSelector = ".earth-pin, .footprint-marker";
    function closeLabels() {
        document.querySelectorAll(markerSelector).forEach(marker => marker.setAttribute("aria-expanded", "false"));
    }
    // Delegation also covers the fallback globe's buttons.
    document.addEventListener("click", event => {
        const marker = event.target.closest(markerSelector);
        if (!marker) return;
        const wasOpen = marker.getAttribute("aria-expanded") === "true";
        closeLabels();
        marker.setAttribute("aria-expanded", String(!wasOpen));
    });
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        closeLabels();
        if (document.activeElement?.matches(markerSelector)) document.activeElement.blur();
    });
    let map, ready = false, timer;
    function fallback() {
        if (container.hidden) return;
        clearTimeout(timer);
        container.hidden = true;
        map?.remove();
        document.querySelector(".earth-stage").hidden = false;
        const script = document.createElement("script");
        script.src = container.dataset.fallback;
        document.body.append(script);
    }
    try {
        map = new maplibregl.Map({
            container,
            center: [places[0]?.lon ?? 105, places[0]?.lat ?? 35],
            zoom: 1.8,
            attributionControl: false,
            style: null
        });
        // Apply globe projection to the initial style, before any tiles are drawn.
        map.setStyle("https://tiles.openfreemap.org/styles/positron", {
            transformStyle: (_, style) => ({
                ...style,
                projection: { type: "globe" },
                layers: style.layers.map(layer => {
                    if (layer.type !== "symbol" || !layer.layout?.["text-field"]) return layer;
                    return { ...layer, paint: { ...layer.paint, "text-color": "#b0b0b0" } };
                })
            })
        });
        timer = setTimeout(fallback, 18000);
        map.on("error", e => {
            if (!ready && [401,403].includes(e.error?.status)) fallback();
        });
        map.on("load", () => {
            ready = true;
            clearTimeout(timer);
            for (const layer of map.getStyle().layers) {
                if (layer.type === "symbol" && layer.layout?.["text-field"] && layer["source-layer"] === "place") {
                    map.setLayoutProperty(layer.id,"text-field",["coalesce",["get","name:zh-Hans"],["get","name:zh"],["get","name"]]);
                }
            }
            places.forEach(place=>{
                const center = [place.lon,place.lat];
                const marker = document.createElement("button");
                marker.type = "button";
                marker.className = "footprint-marker";
                marker.setAttribute("aria-label", place.caption);
                marker.setAttribute("aria-expanded", "false");
                const label = document.createElement("span");
                label.className = "footprint-label";
                label.textContent = place.label;
                if (place.date) {
                    const date = document.createElement("time");
                    date.dateTime = place.date;
                    date.textContent = place.date.replaceAll("-", ".");
                    label.append(date);
                }
                marker.append(label);
                marker.addEventListener("click", () => map.easeTo({center}));
                new maplibregl.Marker({element: marker, anchor: "center"}).setLngLat(center).addTo(map);
            });
        });
    } catch { fallback(); }
})();
