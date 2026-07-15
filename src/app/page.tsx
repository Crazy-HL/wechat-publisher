import { AppShell } from "@/components/app-shell";

export default function HomePage() {
  return (
    <AppShell activePath="/">
      <section className="dashboard" aria-labelledby="dashboard-title">
        <p className="dashboard-kicker">今日工作台</p>
        <h1 className="dashboard-title" id="dashboard-title">把今天的内容工作放在一处</h1>
        <p className="dashboard-intro">查看待处理事项、内容进度与发布状态。随着后续模块接入，今天需要关注的工作会集中显示在这里。</p>
        <div className="empty-state">
          <div>
            <div className="empty-state-mark" aria-hidden="true">文</div>
            <h2>今天还没有待处理内容</h2>
            <p>应用基础框架已经就绪。品牌配置、内容创作、审核与发布能力将在后续阶段逐步接入。</p>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
