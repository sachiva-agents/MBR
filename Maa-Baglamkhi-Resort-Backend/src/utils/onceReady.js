// Share a successful schema bootstrap for this process. Retry failed or deferred work.
module.exports = function onceReady(initialize) {
  let pending;
  return () => {
    if (!pending) {
      pending = Promise.resolve().then(initialize).then(result => {
        if (result === false) pending = undefined;
        return result;
      }, error => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
};
