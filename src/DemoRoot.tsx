import DemoApp from './DemoApp';
import { loadAllGisLayers } from './lib/gisLoader';

// The sample map layers are loaded only when the demonstration is opened.
const gisReady = Promise.race([loadAllGisLayers().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 8000))]);
export default function DemoRoot() { return <DemoApp gisReadyPromise={gisReady} />; }
