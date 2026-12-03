uniform vec3 uInlet;
uniform float uZeroWind;
uniform float uPart;
uniform float uFloorCp;
uniform float uFloorHalfWidth;
uniform float uLoad;
uniform float uWheelbase;
uniform float uWingX;
uniform float uChord;
varying vec3 vInspectionPosition;
varying vec3 vInspectionNormal;
varying vec2 vSurfaceUv;
uniform sampler2D uDetailMap;
uniform vec2 uDetailScale;
uniform vec2 uDetailRepeat;
uniform bool uUseDetailMap;

/* PRESSURE_SURFACE */
float square(float x) { return x*x; }
vec3 coatNormal(vec3 n) {
  if (!uUseDetailMap) return n;
  vec2 st = vSurfaceUv*uDetailRepeat;
  vec3 qx=dFdx(vInspectionPosition), qy=dFdy(vInspectionPosition);
  vec2 sx=dFdx(st), sy=dFdy(st);
  vec3 tx=cross(qy,n), ty=cross(n,qx);
  vec3 tangent=tx*sx.x + ty*sy.x;
  vec3 bitangent=tx*sx.y + ty*sy.y;
  float basis=max(dot(tangent,tangent),dot(bitangent,bitangent));
  if (basis < 1e-15) return n;
  vec3 micro=texture2D(uDetailMap,st).xyz*2.0-1.0;
  return normalize(n*micro.z + inversesqrt(basis)*
    (tangent*micro.x*uDetailScale.x + bitangent*micro.y*uDetailScale.y));
}
vec3 estimatedPressure() {
  vec3 n = normalize(vInspectionNormal);
  float incidence = dot(n, -uInlet);
  float stagnation = pow(max(incidence,0.0),2.0);
  float x = vInspectionPosition.x / uWheelbase;
  // Normal-incidence stagnation, shoulder acceleration and downstream recovery.
  float cp = stagnation - 0.46*(1.0-incidence*incidence) - 0.20*max(-incidence,0.0);
  float shoulder = exp(-square((x-0.32)/0.18));
  float cockpit = exp(-square((x-0.57)/0.15));
  float wheelTrack = smoothstep(0.44,0.76,abs(vInspectionPosition.z));
  float tyres = wheelTrack*(exp(-square(x/0.095))+exp(-square((x-1.0)/0.095)));
  float tangent = max(0.0,1.0-incidence*incidence);
  cp += tangent*(0.28*smoothstep(0.60,1.08,x) - (0.70*shoulder+0.43*cockpit+1.03*tyres)*(0.46+0.54*max(n.y,0.0)));

  if (uPart == 1.0 || uPart == 6.0) {
    float chordPos = (vInspectionPosition.x-uWingX)/max(0.1,uChord);
    float leadingPeak = 0.55 + 0.73*exp(-square((chordPos-0.23)/0.36));
    cp = stagnation + n.y*uLoad*leadingPeak*(n.y>0.0 ? 0.29 : 0.71) - 0.13*(1.0-stagnation);
  } else if (uPart == 4.0 || uPart == 5.0) {
    float localSuction = uFloorCp*(0.67+0.72*exp(-square((x-0.59)/0.28)));
    // Two tunnel suction peaks, a central skid and pressure recovery at the lateral edges.
    float eta = abs(vInspectionPosition.z)/uFloorHalfWidth;
    float passage = exp(-square((eta-0.49)/0.26));
    localSuction *= 0.38 + 1.37*passage;
    if (uPart == 5.0) localSuction *= 0.52 + 0.48*clamp(uLoad,0.0,2.0);
    cp = mix(cp,localSuction,smoothstep(0.02,0.9,-n.y));
    cp = mix(cp,0.08*stagnation,smoothstep(0.2,1.0,n.y));
  } else if (uPart == 2.0 || uPart == 3.0) {
    cp += 0.6*n.y*uLoad;
  }
  return pressureSurface(cp, vInspectionPosition, coatNormal(n), uZeroWind>0.5);
}
