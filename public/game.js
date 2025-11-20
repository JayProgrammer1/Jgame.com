// client game.js
const socket = io("https://unevasively-unnitrogenized-gladys.ngrok-free.dev"); // works with localhost and ngrok
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

let cw, ch;
function resize(){
  cw = canvas.width = window.innerWidth;
  ch = canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

let state = null;
let myId = null;
const input = { up:false, down:false, left:false, right:false, mx:0, my:0, shooting:false };
let mouseDown = false;

// name set
document.getElementById("setNameBtn").addEventListener("click", ()=>{
  const v = document.getElementById("nameInput").value.trim();
  if(v) socket.emit("setName", v);
});

// mouse & keyboard
canvas.addEventListener("mousemove", e=>{
  const rect = canvas.getBoundingClientRect();
  if(state){
    // convert screen mouse to world coords (using the same fit transform as draw)
    const aw = state.arena.w, ah = state.arena.h;
    const scale = Math.min(cw/aw, ch/ah);
    const ox = (cw - aw*scale)/2;
    const oy = (ch - ah*scale)/2;
    input.mx = (e.clientX - rect.left - ox) / scale;
    input.my = (e.clientY - rect.top - oy) / scale;
  } else {
    input.mx = e.clientX; input.my = e.clientY;
  }
});
canvas.addEventListener("mousedown", ()=>{ input.shooting = true; mouseDown = true; });
window.addEventListener("mouseup", ()=>{ input.shooting = false; mouseDown = false; });

window.addEventListener("keydown", e=>{
  if(e.key === "w" || e.key === "W" || e.key === "ArrowUp") input.up = true;
  if(e.key === "s" || e.key === "S" || e.key === "ArrowDown") input.down = true;
  if(e.key === "a" || e.key === "A" || e.key === "ArrowLeft") input.left = true;
  if(e.key === "d" || e.key === "D" || e.key === "ArrowRight") input.right = true;
  if(e.code === "Space") input.shooting = true;
});
window.addEventListener("keyup", e=>{
  if(e.key === "w" || e.key === "W" || e.key === "ArrowUp") input.up = false;
  if(e.key === "s" || e.key === "S" || e.key === "ArrowDown") input.down = false;
  if(e.key === "a" || e.key === "A" || e.key === "ArrowLeft") input.left = false;
  if(e.key === "d" || e.key === "D" || e.key === "ArrowRight") input.right = false;
  if(e.code === "Space") input.shooting = false;
});

// mobile joystick
const joy = document.getElementById("joystick");
const joyInner = document.getElementById("joyInner");
let joyX=0, joyY=0;
let joyActive = false;

function joyToInput(){
  input.up = joyY < -0.3;
  input.down = joyY > 0.3;
  input.left = joyX < -0.3;
  input.right = joyX > 0.3;
}

function setJoyInner(x,y){
  joyInner.style.left = `${35 + x}px`;
  joyInner.style.top = `${35 + y}px`;
}

if(joy){
  joy.addEventListener("touchstart", (e)=>{ joyActive = true; e.preventDefault(); }, {passive:false});
  joy.addEventListener("touchmove", (e)=>{
    const t = e.touches[0];
    const rect = joy.getBoundingClientRect();
    let dx = t.clientX - (rect.left + rect.width/2);
    let dy = t.clientY - (rect.top + rect.height/2);
    const max = 40;
    const d = Math.hypot(dx,dy) || 1;
    if(d > max){ dx = dx/d * max; dy = dy/d * max; }
    setJoyInner(dx, dy);
    joyX = dx / max; joyY = dy / max;

    // convert joystick to world pointer for aiming
    if(state){
      // try to find our player
      const me = (state.players || []).find(p => p.id === myId);
      if(me){
        // aim some distance ahead based on joystick vector (in world coords)
        const aimDist = 300; // world units to aim away from player
        input.mx = me.x + joyX * aimDist;
        input.my = me.y + joyY * aimDist;
      } else {
        // fallback: center of arena
        input.mx = state.arena.w / 2;
        input.my = state.arena.h / 2;
      }
    }
    joyToInput();
    e.preventDefault();
  }, {passive:false});
  joy.addEventListener("touchend", ()=>{
    joyActive = false;
    setJoyInner(0,0);
    joyX = joyY = 0;
    joyToInput();
  });
}

// mobile shoot button
const shootBtn = document.getElementById("shootBtn");
if(shootBtn){
  shootBtn.addEventListener("touchstart", (e)=>{ input.shooting = true; e.preventDefault(); }, {passive:false});
  shootBtn.addEventListener("touchend", (e)=>{ input.shooting = false; e.preventDefault(); }, {passive:false});
}

// receive server state
socket.on("connect", ()=>{ myId = socket.id; });
socket.on("state", s=>{ state = s; });


// send inputs regularly
setInterval(()=>{ if(state) socket.emit("input", input); }, 33);

// rendering
function draw(){
  if(!state){
    ctx.fillStyle = "#000";
    ctx.fillRect(0,0,cw,ch);
    ctx.fillStyle = "#0ff";
    ctx.font = "18px Arial";
    ctx.fillText("Connecting to server...", 20, 40);
    requestAnimationFrame(draw);
    return;
  }

  // world -> screen transform (fit)
  const aw = state.arena.w, ah = state.arena.h;
  const scale = Math.min(cw/aw, ch/ah);
  const ox = (cw - aw*scale)/2;
  const oy = (ch - ah*scale)/2;

  // background
  ctx.fillStyle = "#000011";
  ctx.fillRect(0,0,cw,ch);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // subtle grid
  ctx.strokeStyle = "rgba(255,255,255,0.02)";
  ctx.lineWidth = 1/scale;
  for(let gx=0; gx<aw; gx+=200){ ctx.beginPath(); ctx.moveTo(gx,0); ctx.lineTo(gx,ah); ctx.stroke(); }
  for(let gy=0; gy<ah; gy+=200){ ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(aw,gy); ctx.stroke(); }

  // powerups
  for(const pu of state.powerups || []){
    ctx.save(); ctx.translate(pu.x, pu.y);
    if(pu.type === "heal"){
      ctx.fillStyle="#6f6"; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
      ctx.fillStyle="#fff"; ctx.font="10px Arial"; ctx.fillText("+",-3,4);
    } else if(pu.type === "shield"){
      ctx.fillStyle="#6cf"; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
      ctx.strokeStyle="#fff"; ctx.beginPath(); ctx.arc(0,0,12,0,Math.PI*2); ctx.stroke();
    } else if(pu.type === "rapid"){
      ctx.fillStyle="#ffb86b"; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
      ctx.fillStyle="#000"; ctx.font="10px Arial"; ctx.fillText("R",-5,4);
    }
    ctx.restore();
  }

  // bullets
  ctx.fillStyle = "#fff";
  for(const b of state.bullets || []){
    ctx.beginPath(); ctx.arc(b.x,b.y,4,0,Math.PI*2); ctx.fill();
  }

  // players
  for(const p of state.players || []){
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle || 0);
    const size = 18 + Math.max(0,(p.level-1))*6;
    // ship
    ctx.fillStyle = p.color || "#0ff";
    ctx.beginPath(); ctx.moveTo(size,0); ctx.lineTo(-size*0.6, size*0.6); ctx.lineTo(-size*0.6, -size*0.6); ctx.closePath(); ctx.fill();
    // shield
    if(p.shieldUntil > state.now){
      ctx.strokeStyle = "rgba(100,200,255,0.6)"; ctx.lineWidth = 3/scale;
      ctx.beginPath(); ctx.arc(0,0,size+6,0,Math.PI*2); ctx.stroke();
    }
    // name (draw unrotated)
    ctx.rotate(- (p.angle || 0));
    ctx.fillStyle = "#fff"; ctx.font = "12px Arial"; ctx.fillText(p.name, -size-2, -size-10);
    // health bar
    const hpW = 60;
    ctx.fillStyle = "#222"; ctx.fillRect(-hpW/2, -size-6, hpW, 6);
    const hpPct = Math.max(0,p.health)/p.maxHealth;
    ctx.fillStyle = "#ff5555"; ctx.fillRect(-hpW/2, -size-6, hpW*hpPct, 6);
    // power bar
    ctx.fillStyle = "#222"; ctx.fillRect(-hpW/2, -size-6-8, hpW, 5);
    const powerPct = Math.min(1, (p.power || 0)/200);
    ctx.fillStyle = "#55aaff"; ctx.fillRect(-hpW/2, -size-6-8, hpW*powerPct, 5);
    ctx.restore();
  }

  ctx.restore();

  // update leaderboard DOM
  const lbEl = document.getElementById("leaderboard");
  if(lbEl){
    lbEl.innerHTML = "<h3>Top Players</h3>";
    (state.leaderboard || []).forEach((it, idx)=>{
      const line = document.createElement("div");
      line.style.fontSize = "13px"; line.style.color = "#fff"; line.style.marginBottom = "3px";
      line.textContent = `${idx+1}. ${it.name} — ${it.score}`;
      lbEl.appendChild(line);
    });
  }

  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
