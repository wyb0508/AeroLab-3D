varying vec3 vPosition;
varying vec3 vNormal;
varying vec2 vSurfaceUv;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosition = world.xyz;
  vSurfaceUv = uv;
  // normalMatrix includes the inverse transpose needed for non-uniform model scale.
  vNormal = normalize((vec4(normalMatrix * normal, 0.0) * viewMatrix).xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
}
