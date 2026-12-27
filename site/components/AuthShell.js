import Layout from './Layout'

// Giriş / kaydol çerçevesi: solda logo, sağda form kartı.
export default function AuthShell({ title, heading, lead, children }) {
  return (
    <Layout title={title} noindex>
      <section className="section auth-section">
        <div className="wrap auth-grid">
          <div className="auth-side" aria-hidden="true">
            <div className="hero-art" style={{ maxWidth: 340 }}>
              <div className="halo" /><div className="ring" /><div className="ring r2" />
              <img src="/brand/logo.png" alt="" />
            </div>
          </div>
          <div className="card card-pad auth-card">
            <div className="kicker">4STAR hesabı</div>
            <h1 className="auth-title">{heading}</h1>
            {lead ? <p className="muted" style={{ margin: '0 0 6px' }}>{lead}</p> : null}
            {children}
          </div>
        </div>
      </section>
    </Layout>
  )
}
