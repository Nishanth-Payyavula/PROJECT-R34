
export const PROJECT_CONFIG = {
  name: "PROJECT R34",
  version: "1.0.0",

  vehicle: {
    manufacturer: "Nissan",
    model: "Skyline GT-R",
    generation: "R34",
    variant: "V-Spec II",
    exteriorColor: "#790b20",
    interiorColor: "#241333",
  },

  environment: {
    theme: "cyberpunk",
    location: "futuristic-garage",
    background: "#09080e",
    primaryLighting: "#dc173b",
    secondaryLighting: "#7027bd",
  },

  camera: {
    initialPosition: [5, 3, 7],
    fieldOfView: 45,
    rotationEnabled: true,
    zoomEnabled: true,
  },

  features: {
    exteriorView: true,
    interiorView: true,
    doorAnimation: true,
    headlights: true,
    engineStartAnimation: true,
    exhaustEffects: true,
    engineSound: true,
  },
};
