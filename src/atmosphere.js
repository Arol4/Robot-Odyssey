import * as THREE from 'three';

export function makeSky() {
  const uniforms = {
    horizon: {value:new THREE.Color('#f6bc91')},
    middle: {value:new THREE.Color('#e6aa9a')},
    zenith: {value:new THREE.Color('#807c9c')},
    sun: {value:new THREE.Vector3(.17,.137,-1).normalize()},
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side:THREE.BackSide, fog:false, depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      }`,
    fragmentShader:`
      varying vec3 direction;
      uniform vec3 horizon, middle, zenith, sun;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
      }
      void main() {
        vec3 d=normalize(direction);
        float h=max(d.y,0.0);
        vec3 col=mix(horizon,middle,smoothstep(0.0,.25,h));
        col=mix(col,zenith,smoothstep(.07,.68,h));
        vec2 uv=vec2(atan(d.x,-d.z),h);
        float clouds=noise(uv*vec2(4.5,46.0))*.70+noise(uv*vec2(13.,99.))*.3;
        col=mix(col,vec3(.92,.73,.68),smoothstep(.56,.83,clouds)*smoothstep(.025,.22,h)*.29);
        float dist=length(d-sun);
        col+=vec3(.16,.075,.028)*exp(-dist*7.0);
        col=mix(col,vec3(1.0,.84,.59),smoothstep(.046,.044,dist)*.92);
        gl_FragColor=vec4(col,1.0);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(140,24,12),material);
  mesh.renderOrder=-100;
  mesh.frustumCulled=false;
  return mesh;
}

export function createDust() {
  const positions = [];
  for (let i=0;i<100;i++) {
    const f = n => {const x=Math.sin(i*491.71+n*913.72)*4358.13;return x-Math.floor(x);};
    positions.push((f(1)-.5)*36,f(2)*9,(f(3)-.5)*34);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const mat=new THREE.PointsMaterial({size:.035,color:0xffe9af,transparent:true,opacity:.53,depthWrite:false});
  return new THREE.Points(geo,mat);
}

export function makeSound() {
  let context=null, active=true;
  function wake() {
    if (!active) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!context) context=new Audio();
      if (context.state==='suspended') context.resume().catch(()=>{});
    } catch { /* The game remains playable on systems without an audio device. */ }
  }
  function tone(start,end,duration,kind,volume,delay=0) {
    if (!active || !context || context.state!=='running') return;
    const osc=context.createOscillator(), envelope=context.createGain();
    const now=context.currentTime+delay;
    osc.type=kind;
    osc.frequency.setValueAtTime(start,now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1,end),now+duration);
    envelope.gain.setValueAtTime(.0001,now);
    envelope.gain.exponentialRampToValueAtTime(volume,now+.009);
    envelope.gain.exponentialRampToValueAtTime(.0001,now+duration);
    osc.connect(envelope); envelope.connect(context.destination);
    osc.start(now); osc.stop(now+duration+.02);
    osc.onended=()=>{osc.disconnect();envelope.disconnect();};
  }
  function play(type) {
    if (type==='collect') {tone(620,990,.19,'sine',.10);tone(928,1380,.24,'sine',.075,.10);}
    if (type==='jump') tone(94,240,.16,'triangle',.07);
    if (type==='pulse') {tone(190,38,.32,'triangle',.13);tone(1400,120,.18,'sine',.04);}
    if (type==='damage') tone(112,39,.24,'sawtooth',.06);
    if (type==='kill') tone(360,45,.21,'square',.028);
    if (type==='won' || type==='unlocked') [392,494,587,784].forEach((n,i)=>tone(n,n*1.008,.32,'sine',.055,i*.105));
    if (type==='lost') [262,185,131].forEach((n,i)=>tone(n,n*.86,.36,'triangle',.065,i*.18));
    if (type==='step') tone(75,32,.065,'triangle',.038);
  }
  return {wake,play,set(on){active=!!on;if(active)wake();},dispose(){context?.close().catch(()=>{});}};
}
