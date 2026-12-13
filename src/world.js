import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CRYSTAL_SITES, EXIT, SECTOR_CONFIGS, createLevel, makeTemplates, movable } from './level.js';
import { createDust, makeEnvironmentSwitch, makeSky, makeSound } from './atmosphere.js';

const MODEL_NAMES = ['hero','drone','crystal','building','tree','rock','obstacle','platform','terrain','portal','mesa','spire','antenna'];
const TAU = Math.PI*2;
const START_Z = 12;
const BODY_RADIUS = .42;
const PULSE_RANGE = 5.8;
const clamp = THREE.MathUtils.clamp;
const damp = (from,to,speed,dt) => THREE.MathUtils.lerp(from,to,1-Math.exp(-speed*dt));
const angleDelta = (from,to) => Math.atan2(Math.sin(to-from),Math.cos(to-from));

function radialTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  const ramp=ctx.createRadialGradient(32,32,0,32,32,32);
  ramp.addColorStop(0,'rgba(255,255,255,.9)');
  ramp.addColorStop(.21,'rgba(255,255,255,.55)');
  ramp.addColorStop(.55,'rgba(255,255,255,.16)');
  ramp.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=ramp;ctx.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(canvas);
}

function reflectionMap(renderer) {
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64;
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createLinearGradient(0,0,0,64);
  for(const [offset,color] of [[0,'#969ab8'],[.26,'#e0e1ef'],[.47,'#ffe1b7'],[.52,'#927664'],[.82,'#aa806b'],[1,'#544957']])
    gradient.addColorStop(offset,color);
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,64);
  ctx.fillStyle='#ffefd2';ctx.fillRect(9,12,25,13);
  const source=new THREE.CanvasTexture(canvas);
  source.mapping=THREE.EquirectangularReflectionMapping;source.colorSpace=THREE.SRGBColorSpace;
  const generator=new THREE.PMREMGenerator(renderer);
  const env=generator.fromEquirectangular(source);
  generator.dispose();source.dispose();
  return env;
}

export async function createWorld(canvas,{onChange=()=>{},onEvent=()=>{},onProgress=()=>{}}={}) {
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.02;
  const modelLoader=new GLTFLoader();
  let loaded=0;
  onProgress(0);
  const models=Object.fromEntries(await Promise.all(MODEL_NAMES.map(async name=>{
    const gltf=await modelLoader.loadAsync(import.meta.env.BASE_URL+'models/'+name+'.glb');
    onProgress(++loaded/MODEL_NAMES.length);
    return [name,gltf];
  })));
  const scene=new THREE.Scene();
  scene.background=new THREE.Color('#efb894');
  scene.fog=new THREE.FogExp2('#e9ae92',.014);
  const env=reflectionMap(renderer);scene.environment=env.texture;
  scene.environmentIntensity=.58;
  const sky=makeSky(); scene.add(sky);
  const camera=new THREE.PerspectiveCamera(40,1,.12,230);
  const fill=new THREE.HemisphereLight('#ffe8d6','#89717b',1.5);
  scene.add(fill);
  const sun=new THREE.DirectionalLight('#ffe2b7',2.55);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.camera.near=.1;sun.shadow.camera.far=100;
  sun.shadow.bias=-.0004;sun.shadow.normalBias=.038;
  scene.add(sun,sun.target);
  const rim=new THREE.DirectionalLight('#dff2ff',1.25);
  rim.position.set(8,6,-7);scene.add(rim);

  const templates=makeTemplates(models);
  const stage=createLevel(templates,true);
  const arena=createLevel(templates,false);
  scene.add(stage.group,arena.group);
  const hero=models.hero.scene;
  hero.traverse(child=>{if(child.isMesh){child.castShadow=true;child.receiveShadow=true;}});
  const actor=new THREE.Group();actor.add(hero);scene.add(actor);
  const mixer=new THREE.AnimationMixer(hero);
  const actionFor=name=>{
    const clip=models.hero.animations.find(c=>c.name.toLowerCase().includes(name));
    return clip ? mixer.clipAction(clip) : null;
  };
  const idle=actionFor('idle'),walk=actionFor('walk');
  idle?.play();
  let walking=false;
  function animateWalk(on,sprint=false) {
    if (walk) walk.timeScale=sprint?1.65:1.1;
    if (walking===on || !walk || !idle) return;
    const from=walking?walk:idle, to=on?walk:idle;
    to.reset().play();
    from.crossFadeTo(to,.17,false);
    walking=on;
  }

  const glow=radialTexture();
  function sprite(color,scale,opacity) {
    const material=new THREE.SpriteMaterial({map:glow,color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending});
    const sprite=new THREE.Sprite(material);sprite.scale.setScalar(scale);
    return sprite;
  }
  const shadowMat=new THREE.MeshBasicMaterial({map:glow,color:0x34262e,transparent:true,opacity:.7,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  const shadowGeo=new THREE.PlaneGeometry(1,1);
  const contact=new THREE.Mesh(shadowGeo,shadowMat);contact.rotation.x=-Math.PI/2;
  scene.add(contact);
  const dust=createDust();scene.add(dust);
  const applyEnvironment=makeEnvironmentSwitch({templates,sky,scene,sun,fill,rim,dust});
  const ringGeo=new THREE.RingGeometry(.83,1,32);
  const pulseMesh=new THREE.Mesh(ringGeo,new THREE.MeshBasicMaterial({
    color:0x76fff3,side:THREE.DoubleSide,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending
  }));
  pulseMesh.rotation.x=-Math.PI/2;pulseMesh.visible=false;arena.group.add(pulseMesh);
  let selectedSector=1;
  let difficulty='standard';
  let gameSettings={quality:'balanced',reducedMotion:false,aimAssist:true};
  let activeCrystalSites=CRYSTAL_SITES;
  let activePatrols=SECTOR_CONFIGS[0].patrols;
  let crystals=[];
  let enemies=[];
  let builtSector=0;
  function configureSector(sectorId) {
    const config=SECTOR_CONFIGS.find(sector=>sector.id===sectorId)||SECTOR_CONFIGS[0];
    selectedSector=config.id;activeCrystalSites=config.crystals;activePatrols=config.patrols;
  }
  function rebuildCollectibles() {
    for (const crystal of crystals) {
      arena.group.remove(crystal.model);
      crystal.halo.material.dispose();
    }
    crystals=activeCrystalSites.map(([x,y,z],i)=>{
      const model=movable(templates,'crystal');
      const halo=sprite(0x55fff0,2.05,.27);
      halo.position.y=.86;model.add(halo);
      model.position.set(x,y+.13,z);model.rotation.y=i*1.28;
      arena.group.add(model);
      return {model,halo,x,y,z,active:true};
    });
  }
  function rebuildEnemies() {
    for (const enemy of enemies) {
      arena.group.remove(enemy.model,enemy.shadow);
      enemy.light.material.dispose();
    }
    enemies=activePatrols.map(([x,z],i)=>{
      const model=movable(templates,'drone');
      model.position.set(x,1.13,z);
      const types=['guard','patroller','ranger'];
      const type=types[i%types.length];
      const color=type==='ranger'?0xffca55:type==='guard'?0xff582d:0x76fff3;
      const light=sprite(color,type==='ranger'?1.05:.8,.48);
      light.position.set(0,.65,.54);model.add(light);
      arena.group.add(model);
      const shadow=new THREE.Mesh(shadowGeo,shadowMat);
      shadow.scale.set(type==='guard'?2.6:2.2,type==='ranger'?1.9:1.6,1);shadow.rotation.x=-Math.PI/2;
      arena.group.add(shadow);
      return {model,shadow,light,x,z,alive:true,seed:i*1.32,attackDelay:.65,type,speed:type==='patroller'?2.4:type==='ranger'?1.7:1.8};
    });
  }
  function loadSector(sectorId) {
    configureSector(sectorId);
    if(builtSector!==selectedSector){
      rebuildCollectibles();rebuildEnemies();
      builtSector=selectedSector;
    }
    applyEnvironment(selectedSector);
  }
  loadSector(selectedSector);
  const gateGlow=sprite(0x54ffee,8,.37);
  gateGlow.position.set(EXIT[0],2.3,EXIT[2]);arena.group.add(gateGlow);
  const beamGeometry=new THREE.BufferGeometry();
  beamGeometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(6),3));
  const beam=new THREE.Line(beamGeometry,new THREE.LineBasicMaterial({color:0xffa250,transparent:true,opacity:.9}));
  beam.visible=false;beam.frustumCulled=false;arena.group.add(beam);
  let beamTime=0;
  const particleCount=84;
  const particleCenters=new Float32Array(particleCount*3);
  const particleColors=new Float32Array(particleCount*3);
  for(let i=0;i<particleCount;i++)particleCenters[i*3+1]=-100;
  const particleGeo=new THREE.BufferGeometry();
  particleGeo.setAttribute('position',new THREE.BufferAttribute(particleCenters,3).setUsage(THREE.DynamicDrawUsage));
  particleGeo.setAttribute('color',new THREE.BufferAttribute(particleColors,3).setUsage(THREE.DynamicDrawUsage));
  const particles=new THREE.Points(particleGeo,new THREE.PointsMaterial({size:.105,transparent:true,opacity:.92,vertexColors:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  particles.frustumCulled=false;arena.group.add(particles);
  const lives=Array.from({length:particleCount},()=>({life:0,vx:0,vy:0,vz:0}));
  let particleSlot=0;
  function burst(x,y,z,color,count=18) {
    const tint=new THREE.Color(color);
    for(let i=0;i<count;i++) {
      const n=particleSlot++%particleCount,v=lives[n],a=Math.random()*TAU, s=1+Math.random()*4;
      v.life=.26+Math.random()*.46;v.vx=Math.sin(a)*s;v.vz=Math.cos(a)*s;v.vy=1+Math.random()*3;
      particleCenters.set([x,y,z],n*3);particleColors.set([tint.r,tint.g,tint.b],n*3);
    }
    particleGeo.attributes.color.needsUpdate=true;particleGeo.attributes.position.needsUpdate=true;
  }
  const sound=makeSound();
  function emit(type) {sound.play(type);onEvent(type);}
  const inputs=new Set(),keyInputs=new Map();
  const keyboardMap={
    KeyW:'forward',KeyZ:'forward',ArrowUp:'forward',KeyA:'left',KeyQ:'left',ArrowLeft:'left',
    KeyD:'right',ArrowRight:'right',KeyS:'back',ArrowDown:'back',ShiftLeft:'sprint',ShiftRight:'sprint',Space:'jump',
  };
  const state={phase:'menu',health:100,score:0,crystals:0,totalCrystals:activeCrystalSites.length,elapsed:0,kills:0,pulseCooldown:0,sector:selectedSector};
  const p={x:0,y:0,z:START_Z,vx:0,vy:0,vz:0,grounded:true};
  let yaw=0,pitch=.29,clock=0,hurtTimer=0,stepTimer=0,pulseTime=0,uiTimer=0,nextJump=0;
  let coyoteTime=0;
  let pulseKey='KeyE';
  let pointer=null,drag=0,lastX=0,lastY=0,lastStamp=0,frame=0;
  const camAim=new THREE.Vector3(),camDest=new THREE.Vector3(),target=new THREE.Vector3(),probe=new THREE.Vector3();
  let desiredDpr=Math.min(window.devicePixelRatio||1,1.4),width=0,height=0,slowTime=0,performanceChecked=0;
  const signal=new AbortController();
  const listen=(target,type,fn,options={})=>target.addEventListener(type,fn,{...options,signal:signal.signal});

  function objective() {
    let nearest=null,distance=Infinity;
    for(const c of crystals) {
      if(!c.active)continue;
      const d=Math.hypot(p.x-c.x,p.z-c.z);
      if(d<distance){nearest=c;distance=d;}
    }
    const x=nearest?nearest.x:EXIT[0],z=nearest?nearest.z:EXIT[2];
    return {distance:Math.hypot(x-p.x,z-p.z),bearing:Math.atan2(x-p.x,p.z-z)};
  }
  function getState() {
    const goal=objective();
    return {...state,position:{x:p.x,y:p.y,z:p.z},heading:((yaw*180/Math.PI)%360+360)%360,
      objectiveDistance:goal.distance,objectiveBearing:goal.bearing*180/Math.PI,modelsLoaded:loaded,
      crystalPositions:crystals.map(c=>({x:c.x,z:c.z,active:c.active,y:c.y})),
      enemyPositions:enemies.filter(e=>e.alive).map(e=>({x:e.model.position.x,z:e.model.position.z,type:e.type}))};
  }
  function publish(){onChange(getState());}
  function clearKeys(){inputs.clear();keyInputs.clear();nextJump=0;}
  function setInput(action,active) {
    if(state.phase!=='playing')return;
    if(active){if(action==='jump'&&!inputs.has(action))nextJump=.14;inputs.add(action);}
    else inputs.delete(action);
  }
  function pressed(action){return inputs.has(action)||[...keyInputs.values()].includes(action);}
  function shadowStage(isMenu) {
    const r=isMenu?13:21;
    Object.assign(sun.shadow.camera,{left:-r,right:r,top:r,bottom:-r});
    sun.shadow.camera.updateProjectionMatrix();
    sun.target.position.set(isMenu?1:0,0,isMenu?0:START_Z-4);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-13,22,10));
  }
  function menuCamera() {
    const a=camera.aspect;
    const narrow=a<1.12;
    camera.fov=narrow?48:37;camera.updateProjectionMatrix();
    const dist=narrow?11.4:9.7;
    const drift=gameSettings.reducedMotion?0:clock;
    camera.position.set(Math.sin(drift*.12)*.095,2.72,dist);
    camera.lookAt(0,narrow?-1.85:1.72,-7);
    // Preserve composition across phones, standard laptops, and wide monitors.
    const heroZ=1.92;
    const half=(dist-heroZ)*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*a;
    actor.position.set(Math.min(3.8,half*(narrow?.41:.47)),.405,heroZ);
    actor.rotation.set(0,-.48+Math.sin(drift*.18)*.028,0);
    actor.scale.setScalar(1.18);
    contact.position.set(actor.position.x,.415,heroZ);
    contact.scale.set(2.3,1.65,1);
  }
  function menu() {
    clearKeys();state.phase='menu';stage.group.visible=true;arena.group.visible=false;
    actor.visible=true;hero.visible=true;animateWalk(false);
    scene.fog.density=.014;shadowStage(true);menuCamera();publish();
  }
  function start(sectorId) {
    clearKeys();sound.wake();
    loadSector(sectorId || selectedSector);
    Object.assign(state,{phase:'playing',health:100,score:0,crystals:0,totalCrystals:activeCrystalSites.length,elapsed:0,kills:0,pulseCooldown:0,sector:selectedSector});
    Object.assign(p,{x:0,y:0,z:START_Z,vx:0,vy:0,vz:0,grounded:true});
    yaw=0;pitch=.27;hurtTimer=0;stepTimer=.1;pulseTime=0;coyoteTime=0;
    actor.scale.setScalar(1);actor.rotation.set(0,Math.PI,0);actor.position.set(p.x,p.y,p.z);
    hero.visible=true;animateWalk(false);
    for(const c of crystals){c.active=true;c.model.visible=true;}
    for(const e of enemies){
      e.alive=true;e.model.visible=true;e.shadow.visible=true;
      e.model.position.set(e.x,1,e.z);e.model.rotation.set(0,0,0);e.shadow.position.set(e.x,.045,e.z);
      e.attackDelay=.74;e.charge=0;e.light.material.opacity=.48;
    }
    for(let i=0;i<lives.length;i++){lives[i].life=0;particleCenters[i*3+1]=-100;}
    particleGeo.attributes.position.needsUpdate=true;
    gateGlow.visible=false;pulseMesh.visible=false;beam.visible=false;beamTime=0;
    stage.group.visible=false;arena.group.visible=true;scene.fog.density=.0105;
    camera.fov=55;camera.updateProjectionMatrix();shadowStage(false);moveCamera(1,true);updateContact();publish();
  }
  function selectSector(sectorId) {
    if(state.phase!=='menu')return;
    loadSector(sectorId);
    state.sector=selectedSector;
    state.totalCrystals=activeCrystalSites.length;
    publish();
  }
  function setDifficulty(value) {
    difficulty=['relaxed','standard','expert'].includes(value)?value:'standard';
  }
  function setSettings(settings) {
    gameSettings={...gameSettings,...settings};
    if(settings.rebinds?.pulse){
      pulseKey=settings.rebinds.pulse;
    }
    dust.visible=!gameSettings.reducedMotion;
    const pixelRatio=window.devicePixelRatio||1;
    renderer.shadowMap.enabled=gameSettings.quality!=='performance';
    desiredDpr=gameSettings.quality==='performance'?Math.min(pixelRatio,.82):gameSettings.quality==='quality'?Math.min(pixelRatio,2):Math.min(pixelRatio,1.4);
    resize(true);
  }
  function pause(){if(state.phase==='playing'){clearKeys();state.phase='paused';publish();}}
  function resume(){if(state.phase==='paused'){clearKeys();sound.wake();state.phase='playing';publish();}}
  function finish(phase) {
    if(state.phase!=='playing')return;
    state.phase=phase;clearKeys();animateWalk(false);hero.visible=true;
    if(phase==='won')state.score+=400;
    emit(phase);publish();
  }
  function pulse() {
    if(state.phase!=='playing'||state.pulseCooldown>0)return;
    state.pulseCooldown=difficulty==='relaxed'?0.75:difficulty==='expert'?1.5:1.1;pulseTime=.42;
    pulseMesh.visible=true;pulseMesh.position.set(p.x,p.y+.24,p.z);
    burst(p.x,p.y+.66,p.z,0x67fff3,12);
    emit('pulse');
    for(const e of enemies) {
      const pulseRange=PULSE_RANGE+(gameSettings.aimAssist?.7:0);
      if(!e.alive||Math.hypot(e.model.position.x-p.x,e.model.position.z-p.z)>pulseRange)continue;
      e.alive=false;e.model.visible=false;e.shadow.visible=false;state.score+=75;state.kills++;
      burst(e.model.position.x,e.model.position.y+.52,e.model.position.z,0xffb674,22);
      emit('kill');
    }
    publish();
  }
  function floorAt(x,z,maxHeight) {
    let floor=0;
    for(const b of arena.colliders) {
      if(b.top>maxHeight||b.top<floor)continue;
      if(Math.abs(x-b.x)<b.rx+BODY_RADIUS*.65 && Math.abs(z-b.z)<b.rz+BODY_RADIUS*.65)floor=b.top;
    }
    return floor;
  }
  function blocked(x,z) {
    if(x< -18||x>18||z< -54||z>20)return true;
    for(const b of arena.colliders) {
      if(b.top<=p.y+.12)continue;
      const dx=Math.max(Math.abs(x-b.x)-b.rx,0),dz=Math.max(Math.abs(z-b.z)-b.rz,0);
      if(dx*dx+dz*dz<BODY_RADIUS*BODY_RADIUS)return true;
    }
    return false;
  }
  function stepPlayer(dt) {
    let forward=Number(pressed('forward'))-Number(pressed('back'));
    let right=Number(pressed('right'))-Number(pressed('left'));
    const stride=Math.hypot(forward,right),fast=pressed('sprint');
    if(stride>0){forward/=stride;right/=stride;}
    const speed=fast?7.45:4.65;
    const dx=(Math.sin(yaw)*forward+Math.cos(yaw)*right)*speed;
    const dz=(-Math.cos(yaw)*forward+Math.sin(yaw)*right)*speed;
    p.vx=damp(p.vx,dx,stride?13:17,dt);p.vz=damp(p.vz,dz,stride?13:17,dt);
    if(p.grounded)coyoteTime=.12;else coyoteTime=Math.max(0,coyoteTime-dt);
    if(nextJump>0&&coyoteTime>0){p.vy=8.5;p.grounded=false;coyoteTime=0;nextJump=0;emit('jump');}
    nextJump=Math.max(0,nextJump-dt);
    const nx=p.x+p.vx*dt,nz=p.z+p.vz*dt;
    if(!blocked(nx,p.z))p.x=nx;else p.vx=0;
    if(!blocked(p.x,nz))p.z=nz;else p.vz=0;
    const floor=floorAt(p.x,p.z,p.y+.15);
    p.vy-=21*dt;p.y+=p.vy*dt;
    if(p.y<=floor){p.y=floor;p.vy=0;p.grounded=true;}else p.grounded=false;
    const moving=Math.hypot(p.vx,p.vz)>.25;
    if(moving) actor.rotation.y+=angleDelta(actor.rotation.y,Math.atan2(p.vx,p.vz))*(1-Math.exp(-14*dt));
    actor.position.set(p.x,p.y,p.z);animateWalk(moving&&p.grounded,fast);
    if(moving&&p.grounded) {
      stepTimer-=dt;
      if(stepTimer<=0){sound.play('step');stepTimer=fast?.255:.345;}
    }
  }
  function moveCamera(dt,snap=false) {
    camAim.set(p.x,p.y+1.46,p.z);
    const distance=camera.aspect<1.0?7.3:6.45;
    camDest.set(p.x-Math.sin(yaw)*Math.cos(pitch)*distance,camAim.y+Math.sin(pitch)*distance,p.z+Math.cos(yaw)*Math.cos(pitch)*distance);
    // Shorten the boom when architecture intervenes between camera and actor.
    for(let f=.15;f<1;f+=.09) {
      probe.lerpVectors(camAim,camDest,f);
      if(arena.colliders.some(b=>probe.y<b.top+.14 && Math.abs(probe.x-b.x)<b.rx+.18&&Math.abs(probe.z-b.z)<b.rz+.18)){
        camDest.lerpVectors(camAim,camDest,Math.max(.18,f-.09));break;
      }
    }
    camDest.y=Math.max(.46,camDest.y);
    camera.position.lerp(camDest,snap?1:1-Math.exp(-13*dt));
    target.set(camAim.x+Math.sin(yaw)*1.55,camAim.y-.12,camAim.z-Math.cos(yaw)*1.55);
    camera.lookAt(target);
  }
  function updateContact() {
    const ground=floorAt(p.x,p.z,p.y+.10);
    contact.position.set(p.x,ground+.051,p.z);
    const s=1+Math.min(1.7,p.y-ground)*.25;contact.scale.set(1.64*s,1.29*s,1);
  }
  function clearSight(from,toX,toY,toZ) {
    const length=Math.hypot(toX-from.x,toZ-from.z);
    const slices=Math.max(2,Math.ceil(length/.4));
    for(let step=1;step<slices;step++){
      const t=step/slices,x=from.x+(toX-from.x)*t,z=from.z+(toZ-from.z)*t,y=from.y+.65+(toY-from.y-.65)*t;
      if(arena.colliders.some(b=>b.top>y&&Math.abs(x-b.x)<b.rx&&Math.abs(z-b.z)<b.rz))return false;
    }
    return true;
  }
  function droneWall(x,z) {
    return arena.colliders.some(b=>b.top>2.2 && Math.abs(x-b.x)<b.rx+.45 && Math.abs(z-b.z)<b.rz+.45);
  }
  function itemsAndSentries(dt) {
    for(const [i,c] of crystals.entries()){
      if(!c.active)continue;
      c.model.rotation.y=clock*.74+i*1.28;c.model.position.y=c.y+.16+Math.sin(clock*2.2+i)*.14;
      if(Math.hypot(p.x-c.x,p.z-c.z)<1.24&&Math.abs(p.y-c.y)<1.85){
        c.active=false;c.model.visible=false;state.crystals++;state.score+=100;
        burst(c.x,c.y+.76,c.z,0x7afff3,22);emit('collect');
        if(state.crystals===state.totalCrystals){emit('unlocked');gateGlow.visible=true;}
        publish();
      }
    }
    for(const e of enemies){
      if(!e.alive)continue;
      const old=e.model.position,dx=p.x-old.x,dz=p.z-old.z,d=Math.hypot(dx,dz);
      let tx,tz,speed;
      if(e.type==='ranger' && d<10) {
        const reverse=d<5?-1:0.45;
        tx=old.x+(p.x-old.x)*reverse;tz=old.z+(p.z-old.z)*reverse;speed=e.speed;
      } else if(d<8.1 && Math.hypot(p.x-e.x,p.z-e.z)<13) {tx=p.x;tz=p.z;speed=e.speed*(e.type==='guard'?1.15:1);}
      else {tx=e.x+Math.sin(clock*.58+e.seed)*2.3;tz=e.z+Math.cos(clock*.45+e.seed)*1.7;speed=e.speed*.72;}
      const vx=tx-old.x,vz=tz-old.z,mag=Math.max(.01,Math.hypot(vx,vz));
      if(mag>.69){
        const move=Math.min(mag,speed*dt)/mag,nx=old.x+vx*move,nz=old.z+vz*move;
        if(!droneWall(nx,old.z))old.x=nx;
        if(!droneWall(old.x,nz))old.z=nz;
        const facing=e.type==='ranger'&&d<10?Math.atan2(dx,dz):Math.atan2(vx,vz);
        e.model.rotation.y+=angleDelta(e.model.rotation.y,facing)*(1-Math.exp(-4*dt));
      }
      const base=floorAt(old.x,old.z,2.2);
      old.y=damp(old.y,base+.84+Math.sin(clock*3.1+e.seed)*.20,5,dt);
      e.model.rotation.z=Math.sin(clock*2+e.seed)*.055;
      e.shadow.position.set(old.x,base+.045,old.z);
      e.attackDelay=Math.max(0,e.attackDelay-dt);
      const canAim=e.type==='ranger'&&d<8.5&&d>4&&e.attackDelay<=0&&clearSight(old,p.x,p.y+1.15,p.z);
      e.charge=canAim?Math.min(.38,e.charge+dt):0;
      e.light.material.opacity=.48+e.charge;
      const rangerAttack=e.charge>=.38;
      const closeAttack=d<1.65&&Math.abs(p.y+.9-old.y)<1.6&&e.attackDelay<=0&&clearSight(old,p.x,p.y+1.15,p.z);
      if((closeAttack||rangerAttack)&&hurtTimer<=0){
        const damage=difficulty==='relaxed'?10:difficulty==='expert'?22:15;
        state.health=Math.max(0,state.health-damage);hurtTimer=.78;e.attackDelay=e.type==='ranger'?1.85:1.48;
        if(rangerAttack){
          const line=beamGeometry.attributes.position;
          line.setXYZ(0,old.x,old.y+.65,old.z);line.setXYZ(1,p.x,p.y+1.15,p.z);
          line.needsUpdate=true;beamTime=.16;beam.visible=true;
        }
        burst(p.x,p.y+1.15,p.z,0xff925c,9);emit('damage');publish();
        if(state.health<=0){finish('lost');return;}
      }
    }
    if(state.crystals===state.totalCrystals&&Math.hypot(p.x-EXIT[0],p.z-EXIT[2])<2.35)finish('won');
  }
  function effects(dt) {
    if(beamTime>0){beamTime-=dt;beam.visible=beamTime>0;}
    if(pulseTime>0) {
      pulseTime-=dt;
      const t=1-Math.max(0,pulseTime)/.42;
      pulseMesh.scale.setScalar(.45+(PULSE_RANGE-.45)*t);
      pulseMesh.material.opacity=(1-t)*.76;
      if(pulseTime<=0)pulseMesh.visible=false;
    }
    let changed=false;
    for(let i=0;i<lives.length;i++){
      const v=lives[i];if(v.life<=0)continue;
      changed=true;v.life-=dt;v.vy-=4*dt;
      particleCenters[i*3]+=v.vx*dt;particleCenters[i*3+1]+=v.vy*dt;particleCenters[i*3+2]+=v.vz*dt;
      if(v.life<=0)particleCenters[i*3+1]=-100;
    }
    if(changed)particleGeo.attributes.position.needsUpdate=true;
  }
  let lastRenderedPhase;
  function resize(force=false) {
    const w=canvas.clientWidth||window.innerWidth,h=canvas.clientHeight||window.innerHeight;
    if(!force&&w===width&&h===height)return;
    width=w;height=h;renderer.setPixelRatio(desiredDpr);renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.updateProjectionMatrix();
    lastRenderedPhase=undefined;
  }
  function tick(stamp) {
    frame=requestAnimationFrame(tick);
    const raw=lastStamp?(stamp-lastStamp)/1000:1/60;lastStamp=stamp;
    if(document.hidden)return;
    resize();
    const animated=state.phase==='menu'||state.phase==='playing';
    if(!animated && state.phase===lastRenderedPhase)return;
    const dt=Math.min(raw,.2);
    clock+=dt;
    if(state.phase==='menu'){
      menuCamera();mixer.update(dt);
      dust.position.set(Math.sin(clock*.16)*.55,Math.sin(clock*.23)*.2,Math.cos(clock*.14)*.55);
    }else if(state.phase==='playing'){
      let remaining=dt;
      while(remaining>0 && state.phase==='playing') {
        const step=Math.min(remaining,1/45);remaining-=step;
        state.elapsed+=step;state.pulseCooldown=Math.max(0,state.pulseCooldown-step);hurtTimer=Math.max(0,hurtTimer-step);
        stepPlayer(step);itemsAndSentries(step);
      }
      hero.visible=gameSettings.reducedMotion||hurtTimer<=0||Math.floor(hurtTimer*14)%2===0;
      updateContact();moveCamera(dt);effects(dt);mixer.update(dt);
      sun.target.position.set(p.x,0,p.z-3);sun.position.set(p.x-13,22,p.z+7);
      dust.position.set(p.x+Math.sin(clock*.22)*.45,0,p.z-3);
      uiTimer+=dt;if(uiTimer>=.10){uiTimer=0;publish();}
    }
    sky.position.copy(camera.position);
    renderer.render(scene,camera);
    lastRenderedPhase=state.phase;
    // Lower only the 3D backing resolution on slow GPUs. HTML overlays stay sharp.
    if(performanceChecked<180 && raw<1 && raw>.001){
      performanceChecked++;if(raw>.052)slowTime++;
      if(performanceChecked===60 && slowTime>38 && desiredDpr>.85 && gameSettings.quality==='balanced'){
        desiredDpr=.85;resize(true);
      }
    }
  }
  listen(window,'keydown',e=>{
    if(state.phase!=='playing'||e.metaKey||e.ctrlKey||e.altKey)return;
    if(e.code===pulseKey){if(!e.repeat)pulse();e.preventDefault();return;}
    const action=keyboardMap[e.code]||keyboardMap[e.key];
    if(!action)return;
    e.preventDefault();
    if(action==='jump'&&!e.repeat)nextJump=.14;
    keyInputs.set(e.code,action);
  });
  listen(window,'keyup',e=>{keyInputs.delete(e.code);});
  listen(window,'blur',clearKeys);
  listen(canvas,'pointerdown',e=>{
    if(state.phase!=='playing'||pointer!==null||e.button>2)return;
    pointer=e.pointerId;drag=0;lastX=e.clientX;lastY=e.clientY;
    canvas.setPointerCapture?.(pointer);
  });
  listen(canvas,'pointermove',e=>{
    if(pointer!==e.pointerId||state.phase!=='playing')return;
    const dx=e.clientX-lastX,dy=e.clientY-lastY;
    lastX=e.clientX;lastY=e.clientY;drag+=Math.abs(dx)+Math.abs(dy);
    yaw+=dx*.0052;pitch=clamp(pitch+dy*.004,-.04,.93);
  });
  function release(e) {
    if(pointer!==e.pointerId)return;
    if(e.type==='pointerup' && drag<6 && e.button===0 && e.pointerType!=='touch')pulse();
    if(canvas.hasPointerCapture?.(pointer))canvas.releasePointerCapture(pointer);
    pointer=null;
  }
  listen(canvas,'pointerup',release);listen(canvas,'pointercancel',release);
  listen(canvas,'contextmenu',e=>e.preventDefault());
  listen(canvas,'webglcontextlost',event=>{
    event.preventDefault();
    if(state.phase==='playing')pause();
    onEvent('contextLost');
  });
  listen(canvas,'webglcontextrestored',()=>{
    onEvent('contextRestored');
    publish();
  });
  resize(true);menu();tick(performance.now());
  function dispose(){
    cancelAnimationFrame(frame);signal.abort();sound.dispose();env.dispose();glow.dispose();
    const geometries=new Set(),materials=new Set();
    for(const root of [scene,...Object.values(models).map(g=>g.scene)]) root.traverse(o=>{
      if(o.geometry)geometries.add(o.geometry);
      for(const mat of [o.material].flat())if(mat)materials.add(mat);
    });
    for(const g of geometries)g.dispose();for(const m of materials)m.dispose();
    renderer.dispose();
  }
  return {start,pause,resume,menu,selectSector,setDifficulty,setSettings,setSound:on=>sound.set(on),setInput,pulse,getState,dispose};
}
