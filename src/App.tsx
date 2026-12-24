import { Component, lazy, Suspense, type ReactNode } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ErrorState, Loading } from './components/ui';
import { DatasetProvider } from './state/dataset';

const Overview = lazy(() => import('./pages/Overview'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Seasonal = lazy(() => import('./pages/Seasonal'));
const Growth = lazy(() => import('./pages/Growth'));
const Vegetation = lazy(() => import('./pages/Vegetation'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Reports = lazy(() => import('./pages/Reports'));
const Methods = lazy(() => import('./pages/Methods'));

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    return this.state.error
      ? <div className="p-6"><ErrorState title="This page could not be displayed" message={this.state.error.message} onRetry={() => location.reload()} /></div>
      : this.props.children;
  }
}

export function App() {
  const { pathname } = useLocation();
  return (
    <DatasetProvider>
      <Layout>
        <Boundary key={pathname}>
          <Suspense fallback={<Loading label="Loading page" className="min-h-96" />}>
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/seasonal" element={<Seasonal />} />
              <Route path="/growth" element={<Growth />} />
              <Route path="/vegetation" element={<Vegetation />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/methods" element={<Methods />} />
              <Route path="*" element={<div className="p-6"><h1 className="text-2xl font-semibold">Page not found</h1><Link className="link" to="/">Go to the overview</Link></div>} />
            </Routes>
          </Suspense>
        </Boundary>
      </Layout>
    </DatasetProvider>
  );
}
