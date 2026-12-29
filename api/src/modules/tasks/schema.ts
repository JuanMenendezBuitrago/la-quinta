export const tasksTypeDefs = /* GraphQL */ `
  type TaskPerson {
    id: ID!
    name: String!
    avatar: String
  }

  """Tarea del personal. Con varias personas, la da por hecha cualquiera de ellas."""
  type Task {
    id: ID!
    title: String!
    details: String
    """Vacio: para quien pueda."""
    assignees: [TaskPerson!]!
    """Las que hay que hacer antes que esta."""
    dependsOnIds: [ID!]!
    """YYYY-MM-DD, en el calendario de la tienda."""
    dueDate: String
    """HH:mm, en hora de la tienda; solo con dueDate."""
    dueTime: String
    important: Boolean!
    createdByName: String!
    """ISO; null si esta pendiente."""
    doneAt: String
    doneByName: String
  }

  input TaskInput {
    title: String!
    details: String
    assigneeIds: [ID!]!
    dependsOnIds: [ID!]!
    dueDate: String
    dueTime: String
    important: Boolean!
  }

  extend type Query {
    """Personal: todas las pendientes (por fecha) y las hechas en los ultimos 14 dias (la mas reciente primero), mas
    las anteriores de las que dependa alguna pendiente."""
    tasks: [Task!]!
    """Personal: pendientes para hoy o atrasadas, de quien pregunta o sin asignar. En una cuenta compartida, las de todos."""
    dueTasksCount: Int!
  }

  extend type Mutation {
    """Gestion: crea una tarea."""
    createTask(input: TaskInput!): Task!
    """Gestion: cambia una tarea."""
    updateTask(id: ID!, input: TaskInput!): Task!
    """Gestion: borra una tarea. Las que dependian de ella pasan a depender de las que tenia delante."""
    deleteTask(id: ID!): Boolean!
    """Personal: da una tarea por hecha (queda a su nombre) o la devuelve a pendientes. No se puede
    con otra anterior sin hacer, ni devolver una si ya se hizo otra que dependia de ella."""
    setTaskDone(id: ID!, done: Boolean!): Task!
  }
`;
