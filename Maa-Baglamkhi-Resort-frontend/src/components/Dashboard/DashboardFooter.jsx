const DashboardFooter = ({ contentOffset = 0 }) => (
  <footer id="dashboard-footer"
    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 bg-white px-4 py-3 text-xs leading-5 text-slate-600"
    style={{ marginLeft: contentOffset }}>
    <span>Secured and maintained by <strong>Sachiva Web &amp; Security</strong></span>
    <span>&copy; {new Date().getFullYear()} Sachiva Web &amp; Security. All rights reserved.</span>
  </footer>
);

export default DashboardFooter;
