export async function initRoamSetting(toast) {
  const api = window.lanluoDesktop;
  if (!api?.getRoamEnabled) return;
  const row = document.getElementById('desktop-roam-setting');
  const toggle = document.getElementById('desktop-roam-enabled');
  let enabled;
  try {
    enabled = await api.getRoamEnabled();
    toggle.checked = enabled;
    row.hidden = false;
  } catch (error) {
    toast(`自由走动设置未能读取：${error.message}`);
    return;
  }

  toggle.addEventListener('change', async () => {
    try {
      enabled = await api.setRoamEnabled(toggle.checked);
    } catch (error) {
      toast(`自由走动设置未能保存：${error.message}`);
    }
    toggle.checked = enabled;
  });
}

export function walkPose(phase) {
  const step = phase * 2 * Math.PI;
  const stride = Math.cos(step);
  const swing = Math.sin(step);
  const leftLift = Math.max(0, -swing);
  const rightLift = Math.max(0, swing);
  return {
    bones: {
      hips: [0.015, -0.055 * stride, 0.022 * swing],
      spine: [0.03, 0.07 * stride, -0.018 * swing],
      head: [-0.025, 0.10 * Math.sin(step * 0.19), -0.02 * swing],
      leftUpperLeg: [-0.25 * stride - 0.09 * leftLift, 0, 0],
      rightUpperLeg: [0.25 * stride - 0.09 * rightLift, 0, 0],
      leftLowerLeg: [0.04 + 0.46 * leftLift, 0, 0],
      rightLowerLeg: [0.04 + 0.46 * rightLift, 0, 0],
      leftFoot: [0.09 * stride - 0.22 * leftLift, 0, 0],
      rightFoot: [-0.09 * stride - 0.22 * rightLift, 0, 0],
      leftUpperArm: [0.16 * stride, 0, -1.25],
      rightUpperArm: [-0.16 * stride, 0, 1.25],
      leftLowerArm: [-0.13, 0.08, -0.08],
      rightLowerArm: [-0.13, -0.08, 0.08],
    },
    lift: 0.009 * swing * swing - 0.006,
  };
}
