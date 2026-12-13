export const BLOOM_EXTRACT_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform float uThreshold;
uniform float uHalation;
uniform vec3 uBloomTint;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec3 col = texture(uTex, vUv).rgb;
  float y = luma(col);
  float soft = max(0.08, uThreshold * 0.35);
  float contrib = smoothstep(uThreshold - soft, uThreshold + soft, y);
  vec3 bright = col * contrib;

  if (uHalation > 0.01) {
    // Authentic Cinestill 800T red-orange halation around bright lights
    vec3 halColor = vec3(1.0, 0.24, 0.06) * (y * contrib * 1.45);
    bright = mix(bright, halColor, clamp(uHalation, 0.0, 1.0));
  } else {
    bright *= uBloomTint;
  }

  fragColor = vec4(bright, 1.0);
}
`;

export const GAUSS_BLUR_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uDir;      // (1/w, 0) or (0, 1/h)
uniform float uRadius;

void main() {
  // 9-tap separable Gaussian blur
  const float w0 = 0.2270270270;
  const float w1 = 0.1945945946;
  const float w2 = 0.1216216216;
  const float w3 = 0.0540540541;
  const float w4 = 0.0162162162;

  vec2 stepUv = uDir * uRadius;
  vec3 sum = texture(uTex, vUv).rgb * w0;
  sum += texture(uTex, vUv + stepUv * 1.384615).rgb * w1;
  sum += texture(uTex, vUv - stepUv * 1.384615).rgb * w1;
  sum += texture(uTex, vUv + stepUv * 3.230769).rgb * w2;
  sum += texture(uTex, vUv - stepUv * 3.230769).rgb * w2;
  sum += texture(uTex, vUv + stepUv * 5.0).rgb * w3;
  sum += texture(uTex, vUv - stepUv * 5.0).rgb * w3;
  sum += texture(uTex, vUv + stepUv * 7.0).rgb * w4;
  sum += texture(uTex, vUv - stepUv * 7.0).rgb * w4;

  fragColor = vec4(sum, 1.0);
}
`;
