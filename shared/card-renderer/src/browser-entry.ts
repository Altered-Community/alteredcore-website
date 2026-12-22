import { AlteredRenderApi, registerAlteredCardElement } from './web-component';

if (typeof window !== 'undefined') {
  window.AlteredRender = AlteredRenderApi;
  registerAlteredCardElement();
}

export { AlteredRenderApi, registerAlteredCardElement };
