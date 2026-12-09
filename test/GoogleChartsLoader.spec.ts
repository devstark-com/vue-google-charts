const chartsScriptUrl = 'https://www.gstatic.com/charts/loader.js';

type LoaderModule = typeof import('../src/lib/google-charts-loader');

function importLoader(): LoaderModule {
  let loader: LoaderModule | undefined;

  // The loader keeps module-level state, so every test gets a fresh copy.
  jest.isolateModules(() => {
    loader = require('../src/lib/google-charts-loader');
  });

  return loader as LoaderModule;
}

function createChartsLoaderMock(onLoad: () => void = () => undefined) {
  return {
    load: jest.fn(onLoad),
    setOnLoadCallback: jest.fn((callback: () => void) => callback()),
  };
}

function findLoaderScripts() {
  return document.querySelectorAll(`script[src="${chartsScriptUrl}"]`);
}

// Stands in for gstatic's loader.js: once the script tag is appended it adds
// `charts` to the existing `window.google` object (as the real loader does)
// and fires `load`.
function mockLoaderScriptDownload(
  charts: ReturnType<typeof createChartsLoaderMock>
) {
  const append = document.head.append.bind(document.head);

  return jest
    .spyOn(document.head, 'append')
    .mockImplementation((...nodes: (string | Node)[]) => {
      append(...nodes);

      for (const node of nodes) {
        if (node instanceof HTMLScriptElement && node.src === chartsScriptUrl) {
          setTimeout(() => {
            window.google = Object.assign(window.google ?? {}, {
              charts,
            }) as typeof window.google;
            node.dispatchEvent(new Event('load'));
          });
        }
      }
    });
}

describe('google charts loader', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete window.google;
    findLoaderScripts().forEach(script => script.remove());
  });

  it('injects the charts loader when window.google only holds another Google API', async () => {
    const accounts = { id: { initialize: jest.fn() } };
    // e.g. Google Identity Services or the Maps JS API loaded first
    window.google = { accounts } as unknown as typeof window.google;

    const charts = createChartsLoaderMock();
    mockLoaderScriptDownload(charts);

    const { loadGoogleCharts } = importLoader();
    const google = await loadGoogleCharts('current', {
      packages: ['corechart'],
    });

    expect(findLoaderScripts()).toHaveLength(1);
    expect(charts.load).toHaveBeenCalledWith('current', {
      packages: ['corechart'],
      language: 'en',
      mapsApiKey: undefined,
    });
    expect(google).toBe(window.google);
    expect(google?.charts).toBe(charts);
    expect((google as unknown as { accounts: unknown }).accounts).toBe(
      accounts
    );
  });

  it('uses google.charts without injecting a script when it is already on the page', async () => {
    const charts = createChartsLoaderMock();
    window.google = { charts } as unknown as typeof window.google;

    const append = jest.spyOn(document.head, 'append');

    const { getChartsLoader } = importLoader();

    await expect(getChartsLoader()).resolves.toBe(charts);
    expect(append).not.toHaveBeenCalled();
    expect(findLoaderScripts()).toHaveLength(0);
  });

  it('renders GChart when window.google only holds another Google API', async () => {
    window.google = { accounts: {} } as unknown as typeof window.google;

    const draw = jest.fn();
    const visualization = {
      DataTable: class {},
      DataView: class {},
      arrayToDataTable: jest.fn((rows: unknown[][]) => ({ rows })),
      LineChart: jest.fn(() => ({ draw })),
    };
    const charts = createChartsLoaderMock(() => {
      Object.assign(window.google as object, { visualization });
    });
    mockLoaderScriptDownload(charts);

    let wrapper: import('@vue/test-utils').VueWrapper | undefined;

    // Fresh copies of GChart and its loader, sharing one Vue instance.
    jest.isolateModules(() => {
      const { mount } = require('@vue/test-utils');
      const { GChart } = require('../src');

      wrapper = mount(GChart, {
        props: {
          type: 'LineChart',
          data: [
            ['Year', 'Sales'],
            ['2024', 100],
          ],
          options: { title: 'Sales' },
        },
      });
    });

    await new Promise(resolve => setTimeout(resolve));
    await new Promise(resolve => setTimeout(resolve));

    expect(wrapper?.emitted('ready')).toHaveLength(1);
    expect(visualization.LineChart).toHaveBeenCalledWith(wrapper?.element);
    expect(draw).toHaveBeenCalledWith(
      {
        rows: [
          ['Year', 'Sales'],
          ['2024', 100],
        ],
      },
      { title: 'Sales' }
    );

    wrapper?.unmount();
  });

  it('injects a single loader script when window.google is absent', async () => {
    const charts = createChartsLoaderMock();
    mockLoaderScriptDownload(charts);

    const { getChartsLoader } = importLoader();

    const [first, second] = await Promise.all([
      getChartsLoader(),
      getChartsLoader(),
    ]);

    expect(first).toBe(charts);
    expect(second).toBe(charts);
    expect(findLoaderScripts()).toHaveLength(1);
  });
});
