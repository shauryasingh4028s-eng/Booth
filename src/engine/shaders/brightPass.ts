export const BRIGHT_PASS_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;
uniform vec3 uBloomTint;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  // Input uTex is in Linear RGB
  vec3 col = texture(uTex, vUv).rgb;
  // Convert perceptual threshold to linear space for accurate light-source isolation
  float linThresh = pow(clamp(uThreshold, 0.05, 0.99), 2.2);
  float y = luma(col);

  float knee = max(0.01, linThresh * clamp(uKnee, 0.08, 0.65));
  float soft = y - linThresh + knee;
  soft = clamp(soft, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 1e-5);
  float contrib = max(soft, y - linThresh) / max(y, 1e-4);
  contrib = clamp(contrib, 0.0, 1.0);

  // Measure bright-to-dark edge contrast for 35mm optical halation isolation
  float yL = luma(texture(uTex, vUv - vec2(uTexelSize.x * 2.5, 0.0)).rgb);
  float yR = luma(texture(uTex, vUv + vec2(uTexelSize.x * 2.5, 0.0)).rgb);
  float yU = luma(texture(uTex, vUv + vec2(0.0, uTexelSize.y * 2.5)).rgb);
  float yD = luma(texture(uTex, vUv - vec2(0.0, uTexelSize.y * 2.5)).rgb);
  float edge = clamp((abs(y - yL) + abs(y - yR) + abs(y - yU) + abs(y - yD)) * 0.65, 0.0, 1.0);

  vec3 bright = col * contrib * uBloomTint;
  fragColor = vec4(bright, clamp(contrib * (0.45 + 0.55 * edge), 0.0, 1.0));
}
`;
