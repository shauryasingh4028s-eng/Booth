export const KAWASE_DOWN_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uHalfPixel;
uniform float uOffset;

void main() {
  vec2 d = uHalfPixel * uOffset;
  vec3 sum = texture(uTex, vUv).rgb * 4.0;
  sum += texture(uTex, vUv - d).rgb;
  sum += texture(uTex, vUv + d).rgb;
  sum += texture(uTex, vUv + vec2(d.x, -d.y)).rgb;
  sum += texture(uTex, vUv - vec2(d.x, -d.y)).rgb;
  fragColor = vec4(sum / 8.0, 1.0);
}
`;

export const KAWASE_UP_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uHalfPixel;
uniform float uOffset;

void main() {
  vec2 d = uHalfPixel * uOffset;
  vec3 sum = texture(uTex, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
  sum += texture(uTex, vUv + vec2(-d.x, d.y)).rgb * 2.0;
  sum += texture(uTex, vUv + vec2(0.0, d.y * 2.0)).rgb;
  sum += texture(uTex, vUv + vec2(d.x, d.y)).rgb * 2.0;
  sum += texture(uTex, vUv + vec2(d.x * 2.0, 0.0)).rgb;
  sum += texture(uTex, vUv + vec2(d.x, -d.y)).rgb * 2.0;
  sum += texture(uTex, vUv + vec2(0.0, -d.y * 2.0)).rgb;
  sum += texture(uTex, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
  fragColor = vec4(sum / 12.0, 1.0);
}
`;

export const LUMA_DOWNSAMPLE_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;

void main() {
  // Linearize sRGB input before computing perceptual scene luminance
  vec3 c = pow(max(vec3(0.0), texture(uTex, vUv).rgb), vec3(2.2));
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Encode gently back for RGBA8 readback precision
  fragColor = vec4(pow(clamp(y, 0.0, 1.0), 1.0 / 2.2), 0.0, 0.0, 1.0);
}
`;
