import {requests, storeRequest, storeRequestDetails} from './warehouse-store.js';

export function registerWarehouseRequests({route, manager, integer}) {
  const base = '/api/manager/warehouse-requests';
  route('get', base, async (req, res) => res.json(await requests(manager(req).store_id)));
  route('get', base + '/:id', async (req, res) => {
    const actor = manager(req);
    res.json(await storeRequestDetails(integer(req.params.id), actor.store_id));
  });
  route('post', base, async (req, res) => {
    const id = await storeRequest(manager(req), null, 'create', req.body);
    res.status(201).json({id});
  });
  for (const [method, operation] of [['put','edit'], ['delete','cancel']]) {
    route(method, base + '/:id', async (req, res) => {
      const id = await storeRequest(manager(req), integer(req.params.id), operation, req.body);
      res.json({id});
    });
  }
}
