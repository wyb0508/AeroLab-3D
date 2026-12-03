// World-space analysis lighting. A bounded diffuse term keeps hue and ordering legible.
vec3 pressureSurface(float cp, vec3 positionWorld, vec3 normalWorld, bool noFlow) {
  vec3 viewDir = isOrthographic
    ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])
    : normalize(cameraPosition - positionWorld);
  vec3 n = normalize(normalWorld);
  if (dot(n, viewDir) < 0.0) n = -n;
  vec3 key = normalize(vec3(-0.55, 0.88, 0.32));
  float diffuse = 0.72 + 0.18 * max(0.0, dot(n,key)) + 0.10 * (0.5+0.5*n.y);
  vec3 body = noFlow ? vec3(0.17,0.20,0.22) : pressureRamp((cp+2.0)/3.0);
  // Two long reflected strip lights. Their narrow lobes describe camber and shoulders.
  vec3 reflected = reflect(-viewDir,n);
  float strip = exp(-180.0*((reflected.z-0.29)*(reflected.z-0.29))) * smoothstep(0.35,0.98,reflected.y);
  float rim = exp(-240.0*((reflected.z+0.68)*(reflected.z+0.68))) * smoothstep(0.14,0.74,reflected.y);
  float fresnel = pow(1.0 - clamp(dot(viewDir,n),0.0,1.0), 4.0);
  return body*diffuse + vec3(0.87,0.95,1.0)*(0.038+0.14*fresnel)*strip
                      + vec3(1.0,0.88,0.70)*(0.021+0.055*fresnel)*rim;
}
