// server.js
const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
app.use(express.static(PUBLIC));



// GAME SETTINGS
const TICK_MS = 33;
const ARENA_W = 1600;
const ARENA_H = 900;

let players = {};   // socketId -> player
let bullets = [];   // bullets array
let powerups = [];
let nextBulletId = 1;
let nextPowerupId = 1;

function rand(min, max){ return Math.random()*(max-min)+min; }
function sample(arr){ return arr[Math.floor(Math.random()*arr.length)]; }

function spawnPlayer(id){
  return {
    id,
    x: rand(100, ARENA_W-100),
    y: rand(100, ARENA_H-100),
    vx:0, vy:0, angle:0,
    color: sample(["cyan","lime","yellow","orange","pink","purple","white"]),
    name: "P"+id.slice(0,4),
    health: 100, maxHealth: 100,
    power: 50,
    score: 0, bestScore: 0,
    level: 1,
    lastShot: 0,
    respawning: false,
    spawnTime: 0,
    shieldUntil: 0,
    rapidUntil: 0
  };
}

function getLeaderboard(){
  return Object.values(players)
    .sort((a,b)=>b.bestScore - a.bestScore)
    .slice(0,10)
    .map(p=>({name:p.name, score:p.bestScore}));
}

function spawnPowerup(){
  const types = ["heal","shield","rapid"];
  powerups.push({
    id: (nextPowerupId++).toString(),
    x: rand(80, ARENA_W-80),
    y: rand(80, ARENA_H-80),
    type: sample(types),
    created: Date.now(),
    life: 20000
  });
}

io.on("connection", socket=>{
  console.log("connect", socket.id);
  players[socket.id] = spawnPlayer(socket.id);

  socket.on("setName", name=>{
    if(players[socket.id]) players[socket.id].name = String(name).slice(0,16);
  });

  // input: { up, down, left, right, mx, my, shooting }
  socket.on("input", data=>{
    const p = players[socket.id];
    if(!p) return;
    const speed = 4 + (p.level-1)*0.5;
    let ax=0, ay=0;
    if(data.up) ay -= 1;
    if(data.down) ay += 1;
    if(data.left) ax -= 1;
    if(data.right) ax += 1;
    const len = Math.hypot(ax, ay) || 1;
    ax/=len; ay/=len;
    p.vx = ax * speed;
    p.vy = ay * speed;

    // angle to pointer
    if(typeof data.mx === "number" && typeof data.my === "number"){
      p.angle = Math.atan2(data.my - p.y, data.mx - p.x);
    }

    // shooting handling (server creates bullets)
    const now = Date.now();
    const fireRate = p.rapidUntil > now ? 150 : 300;
    if(data.shooting && now - p.lastShot > fireRate && !p.respawning){
      p.lastShot = now;
      const spd = 8 + Math.min(6, Math.floor((p.power-50)/10));
      const dmg = 8 + Math.floor((p.power-50)/10);
      const bx = p.x + Math.cos(p.angle) * 20;
      const by = p.y + Math.sin(p.angle) * 20;
      bullets.push({
        id: nextBulletId++,
        x: bx, y: by,
        vx: Math.cos(p.angle)*spd + p.vx*0.2,
        vy: Math.sin(p.angle)*spd + p.vy*0.2,
        ownerId: socket.id,
        damage: dmg,
        created: now,
        life: 3000
      });
    }
  });

  socket.on("disconnect", ()=>{
    console.log("disconnect", socket.id);
    delete players[socket.id];
  });
});

// Game loop
setInterval(()=>{
  const now = Date.now();

  // move players
  for(const id in players){
    const p = players[id];
    if(p.respawning){
      if(now - p.spawnTime > 2000){
        p.respawning = false;
        p.health = p.maxHealth;
        p.x = rand(100, ARENA_W-100);
        p.y = rand(100, ARENA_H-100);
      } else continue;
    }
    p.x += p.vx;
    p.y += p.vy;
    // clamp
    p.x = Math.max(20, Math.min(ARENA_W-20, p.x));
    p.y = Math.max(20, Math.min(ARENA_H-20, p.y));
  }

  // move bullets & collisions
  bullets = bullets.filter(b=>{
    const age = now - b.created;
    if(age > b.life) return false;
    b.x += b.vx;
    b.y += b.vy;
    if(b.x < -50 || b.y < -50 || b.x > ARENA_W+50 || b.y > ARENA_H+50) return false;

    for(const pid in players){
      const p = players[pid];
      if(p.respawning) continue;
      if(pid === b.ownerId) continue;
      const r = 18 + (p.level-1)*6;
      if(Math.hypot(b.x-p.x, b.y-p.y) < r){
        if(p.shieldUntil > now){
          // shield eats bullet
        } else {
          p.health -= b.damage;
          if(p.health <= 0){
            const shooter = players[b.ownerId];
            if(shooter){
              shooter.score += 10;
              if(shooter.score > shooter.bestScore) shooter.bestScore = shooter.score;
              shooter.level = Math.floor(shooter.score/50)+1;
              shooter.power = 50 + (shooter.level-1)*20;
              shooter.maxHealth = 100 + (shooter.level-1)*30;
            }
            // victim respawn
            p.respawning = true;
            p.spawnTime = now;
            p.vx = p.vy = 0;
            p.health = 0;
            p.score = Math.max(0, p.score - 5);
          }
        }
        return false;
      }
    }
    return true;
  });

  // expire powerups
  powerups = powerups.filter(pp => (now - pp.created) < pp.life);

  // pickups
  for(const pid in players){
    const p = players[pid];
    if(p.respawning) continue;
    for(let i = powerups.length-1; i>=0; --i){
      const pp = powerups[i];
      if(Math.hypot(pp.x-p.x, pp.y-p.y) < 30){
        if(pp.type === "heal"){
          p.health = Math.min(p.maxHealth, p.health + 40);
        } else if(pp.type === "shield"){
          p.shieldUntil = now + 6000;
        } else if(pp.type === "rapid"){
          p.rapidUntil = now + 7000;
        }
        powerups.splice(i,1);
      }
    }
  }

  // spawn powerups occasionally
  if(Math.random() < 0.015 && powerups.length < 5) spawnPowerup();

  // broadcast compact state
  const state = {
    now,
    arena: { w: ARENA_W, h: ARENA_H },
    players: Object.values(players).map(p=>({
      id:p.id,x:p.x,y:p.y,angle:p.angle,
      color:p.color,name:p.name,health:p.health,maxHealth:p.maxHealth,
      power:p.power,score:p.score,level:p.level,respawning:p.respawning,
      shieldUntil:p.shieldUntil, rapidUntil:p.rapidUntil
    })),
    bullets: bullets.map(b=>({id:b.id,x:b.x,y:b.y})),
    powerups: powerups.map(pp=>({id:pp.id,x:pp.x,y:pp.y,type:pp.type})),
    leaderboard: getLeaderboard()
  };

  io.emit("state", state);

}, TICK_MS);

server.listen(PORT, ()=> console.log("Server started on", PORT));
