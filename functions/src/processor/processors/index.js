import { processTemperature } from './temperature.js';
import { processHumidity } from './humidity.js';
import { processLight } from './light.js';
import { processCamera } from './camera.js';

export const PROCESSORS = {
  temperature: processTemperature,
  humidity: processHumidity,
  light: processLight,
  camera: processCamera,
};
