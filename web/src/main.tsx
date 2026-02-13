import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './index.css';
import Layout from './Layout';
import Login from './Login';
import Player from './Player';
import Admin from './Admin';
import Audit from './Audit';
import Transparency from './Transparency';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/player" replace />} />
          <Route path="login" element={<Login />} />
          <Route path="player" element={<Player />} />
          <Route path="admin" element={<Admin />} />
          <Route path="audit" element={<Audit />} />
          <Route path="transparency" element={<Transparency />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
