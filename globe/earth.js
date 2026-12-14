(async function () {
    const canvas = document.querySelector("#earth");
    const stage = canvas.parentElement;
    const pins = [...stage.querySelectorAll(".earth-pin")];
    const rad = Math.PI / 180;
    let lon = Number(pins[0]?.dataset.lon ?? 105) * rad;
    let lat = Number(pins[0]?.dataset.lat ?? 35) * rad;
    let zoom = 1;
    let targetLon = lon, targetLat = lat, targetZoom = zoom;
    let drag = null;
    const limit = (n, low, high) => Math.max(low, Math.min(high, n));

    try {
        const gl = canvas.getContext("webgl", { alpha: true, antialias: false });
        if (!gl) throw new Error("WebGL unavailable");
        function shader(type, source) {
            const obj = gl.createShader(type);
            gl.shaderSource(obj, source);
            gl.compileShader(obj);
            if (!gl.getShaderParameter(obj, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(obj));
            return obj;
        }
        const program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER, `
            attribute vec2 pos;
            void main() { gl_Position = vec4(pos, 0., 1.); }`));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
            precision highp float;
            uniform vec2 size;
            uniform float radius, latitude, longitude;
            uniform sampler2D surface, water, borders;
            void main() {
                vec2 p = (gl_FragCoord.xy - size * .5) / radius;
                float d = length(p);
                float halo = exp(-abs(d - 1.) * 17.);
                float glow = .14 * halo;
                if (d > 1.) { gl_FragColor = vec4(vec3(glow), glow); return; }
                vec3 n = vec3(p, sqrt(max(0., 1.-d*d)));
                float sl = sin(latitude), cl = cos(latitude);
                float y = n.y * cl + n.z * sl;
                float x = n.z * cl - n.y * sl;
                vec2 uv = vec2(fract(.5 + (longitude + atan(n.x,x))/6.2831853),
                               .5 - asin(clamp(y,-1.,1.))/3.14159265);
                float land = 1. - smoothstep(.05,.75,texture2D(water,uv).r);
                float tone = dot(texture2D(surface,uv).rgb,vec3(.3,.59,.11));
                float light = .56 + .44 * max(0.,dot(n,normalize(vec3(-.42,.66,.8))));
                float rim = pow(1.-n.z, 3.);
                float terrain = (.38 + .64*tone) * light;
                vec3 color = mix(vec3(.045,.053,.063) * (.45+light), vec3(terrain),land);
                // Natural Earth 1:110m land boundaries; the geographic grid is spaced 30 degrees.
                float border = texture2D(borders, uv).r;
                vec2 grid = abs(fract(uv * vec2(12.,6.) + .5) - .5);
                float line = 1. - smoothstep(.001,.012,min(grid.x,grid.y));
                color = mix(color,vec3(.18),border*.75);
                color += vec3(.11) * line * smoothstep(.04,.45,n.z);
                color += rim * (.11 + land * .46);
                float edge = smoothstep(0.,1.5,(1.-d)*radius);
                gl_FragColor = mix(vec4(vec3(glow),glow),vec4(color,1.),edge);
            }`));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
        const pos = gl.getAttribLocation(program, "pos");
        gl.enableVertexAttribArray(pos);
        gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
        const uniform = name => gl.getUniformLocation(program,name);
        await Promise.all(["surface","water","borders"].map(async (name, i) => {
            const img = new Image();
            img.src = canvas.dataset[name];
            await img.decode();
            gl.activeTexture(gl.TEXTURE0+i);
            gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
            gl.uniform1i(uniform(name),i);
        }));
        const loc = Object.fromEntries(["size","latitude","longitude","radius"].map(k=>[k,uniform(k)]));
        const overlay = stage.querySelector(".admin-map");
        const ink = overlay.getContext("2d");
        let labels = [];
        // DataV Atlas administrative centers, with province centroids at overview scale.
        function drawLabels(project, width, height, scale, occupied) {
            if (!ink) return;
            if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
                overlay.width = canvas.width; overlay.height = canvas.height;
            }
            ink.setTransform(scale,0,0,scale,0,0);
            ink.clearRect(0,0,width,height);
            ink.textAlign = "center";
            ink.textBaseline = "middle";
            ink.lineJoin = "round";
            ink.lineWidth = 3;
            ink.strokeStyle = "#17191ae8";
            function overlaps(box) {
                return occupied.some(b=>box[0]<b[2] && box[2]>b[0] && box[1]<b[3] && box[3]>b[1]);
            }
            const visible = [];
            for (const [level,name,lng,phi] of labels) {
                if (level === "city" && zoom < 2.6) continue;
                const {x,y,z} = project(phi,lng);
                if (z > .25 && x>0 && x<width && y>0 && y<height) visible.push({level,name,x,y,z});
            }
            visible.sort((a,b)=>a.level===b.level ? b.z-a.z : a.level==="province" ? -1 : 1);
            for (const {level,name,x,y} of visible) {
                ink.font = level==="province" ? "600 13px sans-serif" : "11px sans-serif";
                const half = ink.measureText(name).width/2+4;
                const box = [x-half,y-9,x+half,y+9];
                if (box[0]<0 || box[2]>width || overlaps(box)) continue;
                occupied.push(box);
                ink.strokeText(name,x,y);
                ink.fillStyle = level==="province" ? "#f3e7cf" : "#e0e1e2";
                ink.fillText(name,x,y);
            }
        }
        function draw() {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            const scale = Math.min(devicePixelRatio,2);
            const r = Math.min(w,h)*.42*zoom;
            const width = Math.round(w*scale), height = Math.round(h*scale);
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width; canvas.height = height;
            }
            gl.viewport(0,0,width,height);
            gl.uniform2f(loc.size,width,height);
            gl.uniform1f(loc.latitude,lat);
            gl.uniform1f(loc.longitude,lon);
            gl.uniform1f(loc.radius,r*scale);
            gl.drawArrays(gl.TRIANGLES,0,3);
            function project(latitude,longitude) {
                const phi = latitude*rad, delta = longitude*rad-lon;
                const c = Math.cos(phi);
                return {
                    x: w/2+r*c*Math.sin(delta),
                    y: h/2-r*(Math.sin(phi)*Math.cos(lat)-c*Math.cos(delta)*Math.sin(lat)),
                    z: Math.sin(phi)*Math.sin(lat)+c*Math.cos(delta)*Math.cos(lat)
                };
            }
            const occupied = [];
            for (const pin of pins) {
                const {x,y,z} = project(Number(pin.dataset.lat),Number(pin.dataset.lon));
                pin.hidden = z<=0 || x<0 || x>w || y<0 || y>h;
                if (pin.hidden) continue;
                pin.style.left = x+"px"; pin.style.top = y+"px";
                const label = pin.firstElementChild;
                const visible = pin.matches(":hover, :focus-visible") || pin.getAttribute("aria-expanded") === "true";
                if (visible) {
                    const width = label.offsetWidth, height = label.offsetHeight;
                    occupied.push([x-width/2, y-16-height, x+width/2, y-16]);
                }
                occupied.push([x-14,y-14,x+14,y+14]);
            }
            drawLabels(project,w,h,scale,occupied);
        }
        fetch(overlay.dataset.labels).then(r=>{
            if (!r.ok) throw new Error("Map labels unavailable");
            return r.json();
        }).then(data=>{ labels=data; draw(); }).catch(e=>console.warn(e));
        let frame = null, last;
        function wake() {
            if (frame !== null) return;
            last = performance.now();
            frame = requestAnimationFrame(animate);
        }
        function animate(time) {
            const dt = limit((time-last)/1000,0,.05);
            last = time;
            const blend = 1-Math.exp(-dt*13);
            lon += (targetLon-lon)*blend;
            lat += (targetLat-lat)*blend;
            zoom += (targetZoom-zoom)*blend;
            const moving = Math.max(Math.abs(targetLon-lon),
                Math.abs(targetLat-lat), Math.abs(targetZoom-zoom)) > .0001;
            if (!moving) { lon=targetLon; lat=targetLat; zoom=targetZoom; }
            draw();
            frame = moving ? requestAnimationFrame(animate) : null;
        }
        function rotate(dx,dy) {
            targetLon += dx;
            targetLat = limit(targetLat+dy,-Math.PI/2,Math.PI/2);
            wake();
        }
        function magnify(value) { targetZoom = limit(targetZoom*value,.65,40); wake(); }
        canvas.onpointerdown = e => {
            if (drag || e.button !== 0) return;
            canvas.setPointerCapture(e.pointerId);
            drag = {id:e.pointerId,x:e.clientX,y:e.clientY};
        };
        canvas.onpointermove = e => {
            if (e.pointerId !== drag?.id) return;
            rotate((drag.x-e.clientX)*.006/zoom,(e.clientY-drag.y)*.006/zoom);
            drag.x=e.clientX; drag.y=e.clientY;
        };
        canvas.onlostpointercapture = () => { drag=null; };
        canvas.addEventListener("wheel",e=>{
            e.preventDefault(); magnify(Math.exp(-limit(e.deltaY,-200,200)*.002));
        },{passive:false});
        canvas.onkeydown = e => {
            const actions = {ArrowLeft:()=>rotate(-.1,0),ArrowRight:()=>rotate(.1,0),
                ArrowUp:()=>rotate(0,.1),ArrowDown:()=>rotate(0,-.1),
                "+":()=>magnify(1.15),"=":()=>magnify(1.15),"-":()=>magnify(1/1.15)};
            if (actions[e.key]) { e.preventDefault(); actions[e.key](); }
        };
        pins.forEach(pin=>{
            pin.onclick = () => {
                targetLat=Number(pin.dataset.lat)*rad;
                targetZoom=Math.max(targetZoom,8);
                const delta=Number(pin.dataset.lon)*rad-lon;
                targetLon=lon+Math.atan2(Math.sin(delta),Math.cos(delta));
                wake();
                pin.focus({preventScroll:true});
            };
        });
        new ResizeObserver(draw).observe(canvas);
        draw();
    } catch (error) {
        console.warn("Footprints globe:", error);
        stage.querySelector(".earth-error").textContent="Globe unavailable.";
    }
})();
